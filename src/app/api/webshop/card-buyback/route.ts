/**
 * Losse kaarten verkopen via de webshop (2026-12-08).
 *
 * GET  = kaartenlijst met inkoopprijzen voor de pagina (openbaar, een uur gecachet in het geheugen).
 *        ?lang=en of ?lang=de geeft de verkoopvoorwaarden in die taal, de rest is gelijk.
 * POST = aanvraag: wij rekenen het bedrag na met diezelfde lijst en mailen de klant meteen het verzendadres, plus een
 *        melding naar de winkel. Er zit bewust geen goedkeurstap tussen (besluit Youri). Daarom zijn foute prijzen al
 *        uit de lijst gehaald (buyback-price-check.ts) en geldt een maximum per kaart.
 * Zag de klant een ander bedrag dan wij nu uitrekenen, dan versturen we niets (409) en ververst de pagina de prijzen.
 * Tegen misbruik: zelfde aanpak als bulk-request (Origin, honeypot, invultijd, limieten).
 */

import { gzipSync } from "node:zlib";
import { NextRequest, NextResponse } from "next/server";
import { sendEmail } from "@/lib/email/send-email";
import { normalizeIban } from "@/lib/validations/iban";
import { BULK_NOTIFY_EMAIL, BULK_SHOP_EMAIL } from "@/lib/webshop/bulk-request";
import { cardBuybackRateLimit, getCardCatalog } from "@/lib/webshop/card-buyback";
import { CARD_BUYBACK_RULES, calculateCardBuyback, cardBuybackSchema, type CardCatalog } from "@/lib/webshop/card-buyback-config";
import { renderCardBuybackCustomerEmail, renderCardBuybackShopEmail } from "@/lib/webshop/card-buyback-email";
import { TERMS_LABEL, TERMS_TEXT, TERMS_VERSION, buybackLocale, type BuybackLocale } from "@/lib/webshop/card-buyback-terms";
import { clientIp, webshopOrigin, webshopOriginRequired, webshopPreflight, webshopReply as reply } from "@/lib/webshop/cors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function OPTIONS(req: NextRequest) {
  return webshopPreflight(webshopOrigin(req.headers.get("origin")));
}

// Railway comprimeert niet zelf: 950 kB zonder, 210 kB met gzip. Eén keer inpakken per versie van de lijst en per taal.
const packed: Partial<Record<BuybackLocale, { data: CardCatalog; body: Uint8Array<ArrayBuffer> }>> = {};

export async function GET(req: NextRequest) {
  try {
    const data = await getCardCatalog(), lang = buybackLocale(req.nextUrl.searchParams.get("lang"));
    const inLang = () => ({ ...data, terms: { version: TERMS_VERSION, label: TERMS_LABEL[lang], text: TERMS_TEXT[lang] } });
    const headers = { "Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=600", Vary: "Accept-Encoding" };
    if (!req.headers.get("accept-encoding")?.includes("gzip")) return NextResponse.json(inLang(), { headers });
    let p = packed[lang];
    if (p?.data !== data) p = packed[lang] = { data, body: new Uint8Array(gzipSync(JSON.stringify(inLang()))) };
    return new NextResponse(p.body, { headers: { ...headers, "Content-Type": "application/json", "Content-Encoding": "gzip" } });
  } catch (err) {
    console.error("[card-buyback] lijst mislukt:", (err as Error).message);
    return NextResponse.json({ error: "catalog" }, { status: 503, headers: { "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" } });
  }
}

export async function POST(req: NextRequest) {
  const origin = webshopOrigin(req.headers.get("origin"));
  if (!origin && webshopOriginRequired) return reply(null, 403, { ok: false, error: "origin" });

  let raw: unknown;
  try { raw = await req.json(); } catch { return reply(origin, 400, { ok: false, error: "json" }); }
  const parsed = cardBuybackSchema.safeParse(raw);
  if (!parsed.success) return reply(origin, 400, { ok: false, error: "invalid", fields: parsed.error.issues.map((i) => i.path.join(".")) });
  const d = { ...parsed.data, iban: normalizeIban(parsed.data.iban) };

  if (d.website || (d.elapsed != null && d.elapsed < 4000)) {
    console.warn("[card-buyback] genegeerd (honeypot/te snel)", { elapsed: d.elapsed });
    return reply(origin, 200, { ok: true, mailed: true });
  }

  let calc;
  try { calc = calculateCardBuyback(await getCardCatalog(), d.items); } catch (err) {
    console.error("[card-buyback] lijst mislukt:", (err as Error).message);
    return reply(origin, 503, { ok: false, error: "catalog" });
  }
  // ook nieuwe voorwaarden: de klant moet akkoord gaan met de versie die nu geldt
  if (d.termsVersion !== TERMS_VERSION || calc.refused.length || calc.totalCents !== Math.round(d.clientTotal * 100)) return reply(origin, 409, { ok: false, error: "changed" });
  if (calc.totalCents < CARD_BUYBACK_RULES.min * 100) return reply(origin, 400, { ok: false, error: "minimum" });
  if (!cardBuybackRateLimit(clientIp(req.headers), d.email)) return reply(origin, 429, { ok: false, error: "rate" });

  const shop = origin?.startsWith("https://") ? origin : "https://cards-center.nl";
  const base = `${shop}${d.root}`;

  // De winkelmail eerst: zonder melding weten wij niet dat er een pakket komt, dan krijgt de klant ook geen adres.
  const c = renderCardBuybackCustomerEmail(d, calc, base);
  let customerMailed = true;
  const s = renderCardBuybackShopEmail(d, calc, { customerMailed: true, market: base.replace(/^https:\/\/(www\.)?/, "") });
  try {
    await sendEmail({ to: BULK_NOTIFY_EMAIL, subject: s.subject, html: s.html, text: s.text, replyTo: d.email });
  } catch (err) {
    console.error("[card-buyback] winkelmail mislukt:", (err as Error).message);
    return reply(origin, 502, { ok: false, error: "mail" });
  }
  try {
    await sendEmail({ to: d.email, subject: c.subject, html: c.html, text: c.text, replyTo: BULK_SHOP_EMAIL });
  } catch (err) {
    customerMailed = false;
    console.error("[card-buyback] klantmail mislukt:", (err as Error).message);
    const w = renderCardBuybackShopEmail(d, calc, { customerMailed: false, market: base.replace(/^https:\/\/(www\.)?/, "") });
    await sendEmail({ to: BULK_NOTIFY_EMAIL, subject: `LET OP, klant kreeg geen mail: ${w.subject}`, html: w.html, text: w.text, replyTo: d.email })
      .catch((e) => console.error("[card-buyback] waarschuwing mislukt:", (e as Error).message));
  }
  console.log("[card-buyback] verstuurd", { total: calc.totalCents / 100, cards: calc.count, customerMailed });
  return reply(origin, 200, { ok: true, mailed: customerMailed, total: calc.totalCents / 100 });
}
