/**
 * Voorraadmelding vanuit de webshop (cards-center.nl), 2026-12-02.
 *
 * Publiek endpoint (geen login): de knop "Melding" bij een uitverkocht artikel in het Shopify-thema
 * (assets/cc-restock.js) post hier e-mailadres + variant naartoe. Nogmaals klikken op "Melding aan" stuurt
 * action "off": dan zetten we alleen die ene melding van dat adres uit (antwoord altijd ok). Er gaat bij het aanzetten géén mail uit;
 * de mail komt pas als het artikel weer op voorraad is (avondjob webshop-restock-digest, 19:30).
 * Tegen misbruik: alleen vanaf de webshop-domeinen, honeypot, limieten per IP/e-mail en max. actieve meldingen
 * per adres; de mail gaat alleen over echte Shopify-producten (titel uit de Admin API, niet van de bezoeker).
 */

import { NextRequest } from "next/server";
import { clientIp, webshopOrigin, webshopOriginRequired, webshopPreflight, webshopReply as reply, WEBSHOP_ALLOWED_ORIGINS } from "@/lib/webshop/cors";
import { restockRateLimit, restockRequestSchema, subscribeRestock, unsubscribeRestock } from "@/lib/webshop/restock";
import { createRestockUnsubscribeToken } from "@/lib/webshop/restock-core";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function OPTIONS(req: NextRequest) {
  return webshopPreflight(webshopOrigin(req.headers.get("origin")));
}

export async function POST(req: NextRequest) {
  const origin = webshopOrigin(req.headers.get("origin"));
  if (!origin && webshopOriginRequired) return reply(null, 403, { ok: false, error: "origin" });

  let raw: unknown;
  try { raw = await req.json(); } catch { return reply(origin, 400, { ok: false, error: "json" }); }
  const parsed = restockRequestSchema.safeParse(raw);
  if (!parsed.success) {
    return reply(origin, 400, { ok: false, error: "invalid", fields: parsed.error.issues.map((i) => i.path.join(".")) });
  }
  const d = parsed.data;

  // honeypot: doen alsof het gelukt is, niets bewaren
  if (d.website) {
    console.warn("[webshop-restock] genegeerd (honeypot)");
    return reply(origin, 200, { ok: true });
  }

  if (!restockRateLimit(clientIp(req.headers), d.email)) return reply(origin, 429, { ok: false, error: "rate" });

  // domein van de webshop (bepaalt de links in de mail); localhost in dev → .nl
  const shopOrigin = origin && WEBSHOP_ALLOWED_ORIGINS.includes(origin) ? origin.replace("://www.", "://") : "https://cards-center.nl";

  // sleutel waarmee deze browser later zijn openstaande meldingen kan opvragen (tab Meldingen op de wishlist)
  const token = createRestockUnsubscribeToken(d.email);
  try {
    if (d.action === "off") {
      await unsubscribeRestock(d.email, d.variantId);
      return reply(origin, 200, { ok: true, off: true, token });
    }
    const r = await subscribeRestock(d, shopOrigin);
    if (!r.ok) return reply(origin, r.error === "limit" ? 429 : 409, { ok: false, error: r.error });
    return reply(origin, 200, { ok: true, already: r.already, token });
  } catch (err) {
    console.error("[webshop-restock] opslaan mislukt:", (err as Error).message);
    return reply(origin, 500, { ok: false, error: "server" });
  }
}
