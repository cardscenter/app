/**
 * Bulkaanvraag vanuit de webshop (cards-center.nl/pages/bulk-verkopen), 2026-12-01.
 *
 * Publiek endpoint (geen login): het bulkformulier van het Shopify-thema post hier zijn gegevens naartoe.
 * Wij rekenen het bedrag opnieuw uit met de prijzen van de live pagina en sturen via Resend:
 *   1. een compacte melding met alle gegevens naar de winkel (BULK_NOTIFY_EMAIL, standaard info@cards-center.nl),
 *      antwoordadres = de klant;
 *   2. de bevestiging (akkoord op het bedrag) naar de klant, antwoordadres = info@cards-center.nl.
 * Lukt stap 1 niet, dan antwoorden we met een fout en verstuurt de pagina het gewone Shopify-contactformulier,
 * zodat geen aanvraag verloren gaat.
 * Tegen misbruik: alleen vanaf de webshop-domeinen (CORS + Origin-check), honeypot, minimale invultijd,
 * limieten per IP en per e-mailadres, vaste mailtekst (geen vrije tekst van de bezoeker naar de klant behalve de naam).
 */

import { NextRequest, NextResponse } from "next/server";
import { sendEmail } from "@/lib/email/send-email";
import {
  BULK_ALLOWED_ORIGINS, BULK_NOTIFY_EMAIL, BULK_SHOP_EMAIL,
  bulkLocale, bulkRateLimit, bulkRequestSchema, calculateBulk, cleanIban, getBulkPricing,
} from "@/lib/webshop/bulk-request";
import { renderBulkCustomerEmail, renderBulkShopEmail } from "@/lib/webshop/bulk-request-email";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DEV = process.env.NODE_ENV !== "production";

function allowedOrigin(origin: string | null): string | null {
  if (!origin) return null;
  if (BULK_ALLOWED_ORIGINS.includes(origin)) return origin;
  if (DEV && /^http:\/\/localhost(:\d+)?$/.test(origin)) return origin;
  return null;
}

function cors(origin: string | null) {
  const h: Record<string, string> = { "Cache-Control": "no-store", Vary: "Origin" };
  if (origin) {
    h["Access-Control-Allow-Origin"] = origin;
    h["Access-Control-Allow-Methods"] = "POST, OPTIONS";
    h["Access-Control-Allow-Headers"] = "Content-Type";
    h["Access-Control-Max-Age"] = "86400";
  }
  return h;
}

const reply = (origin: string | null, status: number, body: Record<string, unknown>) =>
  NextResponse.json(body, { status, headers: cors(origin) });

export function OPTIONS(req: NextRequest) {
  const origin = allowedOrigin(req.headers.get("origin"));
  return new NextResponse(null, { status: origin ? 204 : 403, headers: cors(origin) });
}

export async function POST(req: NextRequest) {
  const origin = allowedOrigin(req.headers.get("origin"));
  if (!origin && !DEV) return reply(null, 403, { ok: false, error: "origin" });

  let raw: unknown;
  try { raw = await req.json(); } catch { return reply(origin, 400, { ok: false, error: "json" }); }
  const parsed = bulkRequestSchema.safeParse(raw);
  if (!parsed.success) {
    return reply(origin, 400, { ok: false, error: "invalid", fields: parsed.error.issues.map((i) => i.path.join(".")) });
  }
  const d = { ...parsed.data, iban: parsed.data.pay === "bank" ? cleanIban(parsed.data.iban) : "", holder: parsed.data.pay === "bank" ? parsed.data.holder : "" };

  // honeypot en te snel ingevuld: doen alsof het gelukt is, niets versturen
  if (d.website || (d.elapsed != null && d.elapsed < 4000)) {
    console.warn("[bulk-request] genegeerd (honeypot/te snel)", { elapsed: d.elapsed });
    return reply(origin, 200, { ok: true, mailed: true });
  }

  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "onbekend";
  if (!bulkRateLimit(ip, d.email)) return reply(origin, 429, { ok: false, error: "rate" });

  let pricing;
  try { pricing = await getBulkPricing(); } catch (err) {
    console.error("[bulk-request]", (err as Error).message);
    return reply(origin, 503, { ok: false, error: "pricing" });
  }
  const calc = calculateBulk(d.qty, pricing, d.pay);
  if (!calc.lines.length || calc.total < pricing.min) return reply(origin, 400, { ok: false, error: "minimum" });

  const locale = bulkLocale(d.locale);
  // markt-prefix uit het pad van de bedankpagina (bv. /de-de), alleen een nette vorm
  const m = (d.returnTo || "").match(/^((?:\/[a-z]{2}(?:-[a-z]{2})?)?)\/pages\/[a-z0-9-]+$/);
  const shopOrigin = origin && BULK_ALLOWED_ORIGINS.includes(origin) ? origin : "https://cards-center.nl";
  const base = `${shopOrigin}${m ? m[1] : ""}`;
  const market = `${shopOrigin.replace(/^https:\/\/(www\.)?/, "")}${m && m[1] ? m[1] : ""}`;

  // 1. klant
  let customerMailed = false;
  try {
    const c = renderBulkCustomerEmail(d, calc, locale, base);
    await sendEmail({ to: d.email, subject: c.subject, html: c.html, text: c.text, replyTo: BULK_SHOP_EMAIL });
    customerMailed = true;
  } catch (err) {
    console.error("[bulk-request] klantmail mislukt:", (err as Error).message);
  }

  // 2. winkel (moet lukken, anders valt de pagina terug op het Shopify-formulier)
  try {
    const s = renderBulkShopEmail(d, calc, locale, { customerMailed, clientTotal: d.clientTotal, market });
    await sendEmail({ to: BULK_NOTIFY_EMAIL, subject: s.subject, html: s.html, text: s.text, replyTo: d.email });
  } catch (err) {
    console.error("[bulk-request] winkelmail mislukt:", (err as Error).message);
    return reply(origin, 502, { ok: false, error: "mail", mailed: customerMailed });
  }

  console.log("[bulk-request] verstuurd", { total: calc.total, pay: d.pay, locale, market, customerMailed });
  return reply(origin, 200, { ok: true, mailed: customerMailed, total: calc.total });
}
