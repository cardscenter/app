import "server-only";
import { z } from "zod";
import { isValidIbanFormat, normalizeIban } from "@/lib/validations/iban";

/**
 * Bulkverkoop via de webshop (cards-center.nl/pages/bulk-verkopen), 2026-12-01.
 *
 * De webshop heeft geen eigen server; het bulkformulier post naar /api/webshop/bulk-request in deze app,
 * die via Resend twee mails stuurt: een bevestiging (= akkoord op het berekende bedrag) aan de klant en een
 * compacte melding met alle gegevens aan de winkel. Lukt dat niet, dan valt de pagina terug op het gewone
 * Shopify-contactformulier (zie assets/cc-bulk-calculator.js in de repo cards-center-website).
 *
 * De prijzen, het minimum en de tegoedbon-bonus komen NIET van de klant: ze worden van de live bulkpagina
 * gelezen (data-attributen van de calculator, gecachet), zodat het bedrag in de bevestiging altijd klopt met
 * wat de winkel in de thema-editor heeft ingesteld.
 */

export const BULK_IDS = ["common", "rare", "holo", "reverse", "ultra", "pokeball", "masterball", "oversized", "codes", "coins", "sleeves", "playmats", "energy"] as const;
export type BulkId = (typeof BULK_IDS)[number];
export type BulkLocale = "nl" | "en" | "de";

export const BULK_ALLOWED_ORIGINS = [
  "https://cards-center.nl",
  "https://www.cards-center.nl",
  "https://cards-center.eu",
  "https://www.cards-center.eu",
];

const PRICING_URL = process.env.BULK_PRICING_URL || "https://cards-center.nl/pages/bulk-verkopen";
export const BULK_NOTIFY_EMAIL = process.env.BULK_NOTIFY_EMAIL || "info@cards-center.nl";
export const BULK_SHOP_EMAIL = "info@cards-center.nl";

export const bulkRequestSchema = z.object({
  v: z.literal(1),
  locale: z.string().max(10).optional(),
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().toLowerCase().email().max(160),
  pay: z.enum(["bank", "credit"]),
  iban: z.string().max(42).optional().default(""),
  holder: z.string().trim().max(120).optional().default(""),
  cond: z.literal("mint"),
  auth: z.literal("yes"),
  lang: z.literal("yes"),
  notes: z.string().max(2000).optional().default(""),
  qty: z.record(z.string(), z.number().int().min(0).max(999999)),
  clientTotal: z.number().optional(),
  /** pad van de bedankpagina op de webshop (incl. markt-prefix, bv. /de-de/pages/...) */
  returnTo: z.string().max(200).optional(),
  /** honeypot: echte bezoekers laten dit leeg */
  website: z.string().max(200).optional(),
  /** ms tussen laden van de pagina en versturen */
  elapsed: z.number().optional(),
}).superRefine((d, ctx) => {
  if (d.pay === "bank") {
    if (!isValidIbanFormat(d.iban)) ctx.addIssue({ code: "custom", path: ["iban"], message: "iban" });
    if (d.holder.length < 2) ctx.addIssue({ code: "custom", path: ["holder"], message: "holder" });
  }
});
export type BulkRequestInput = z.infer<typeof bulkRequestSchema>;

export function bulkLocale(raw?: string): BulkLocale {
  const l = (raw || "").toLowerCase().slice(0, 2);
  return l === "en" || l === "de" ? l : "nl";
}

// ── prijzen van de live pagina ──────────────────────────────────────────────

export interface BulkPricing {
  rows: Record<string, { price: number; per: number }>;
  min: number;
  bonus: number; // procent extra bij tegoedbon
  fetchedAt: number;
}

const PRICING_TTL = 10 * 60 * 1000;
const g = globalThis as unknown as { __bulkPricing?: BulkPricing };

export function parseBulkPricing(html: string): BulkPricing | null {
  const rows: BulkPricing["rows"] = {};
  const re = /data-cc-bc-row[^>]*?data-id="([a-z]+)"[^>]*?data-price="([0-9.]+)"[^>]*?data-per="([0-9]+)"/g;
  for (const m of html.matchAll(re)) rows[m[1]] = { price: parseFloat(m[2]), per: parseInt(m[3], 10) || 1 };
  const cfg = html.match(/<script type="application\/json" data-cc-bc-config>([\s\S]*?)<\/script>/);
  let min = NaN, bonus = NaN;
  if (cfg) {
    try { const j = JSON.parse(cfg[1]); min = Number(j.min); bonus = Number(j.bonus); } catch { /* hieronder afgevangen */ }
  }
  if (Object.keys(rows).length < 5 || !Number.isFinite(min) || !Number.isFinite(bonus)) return null;
  return { rows, min, bonus, fetchedAt: Date.now() };
}

export async function getBulkPricing(): Promise<BulkPricing> {
  const cached = g.__bulkPricing;
  if (cached && Date.now() - cached.fetchedAt < PRICING_TTL) return cached;
  try {
    const res = await fetch(PRICING_URL, { headers: { "user-agent": "CardsCenter-bulk/1.0", accept: "text/html" }, signal: AbortSignal.timeout(8000), cache: "no-store" });
    if (!res.ok) throw new Error(`status ${res.status}`);
    const parsed = parseBulkPricing(await res.text());
    if (!parsed) throw new Error("calculator niet gevonden in de pagina");
    g.__bulkPricing = parsed;
    return parsed;
  } catch (err) {
    if (cached) {
      console.warn("[bulk-request] prijzen ophalen mislukt, oude prijzen gebruikt:", (err as Error).message);
      return cached;
    }
    throw new Error(`prijzen niet beschikbaar: ${(err as Error).message}`);
  }
}

// ── berekening (zelfde regels als assets/cc-bulk-calculator.js) ────────────

export interface BulkLine { id: BulkId; qty: number; price: number; per: number; value: number }
export interface BulkCalc { lines: BulkLine[]; base: number; bonusAmount: number; total: number; min: number; bonusPct: number }

export function calculateBulk(qty: Record<string, number>, pricing: BulkPricing, pay: "bank" | "credit"): BulkCalc {
  const lines: BulkLine[] = [];
  let base = 0;
  for (const id of BULK_IDS) {
    const q = Math.max(0, Math.floor(qty[id] || 0));
    const p = pricing.rows[id];
    if (!q || !p) continue;
    const value = p.per === 1000 ? Math.ceil((q * p.price * 100) / 1000) / 100 : Math.round(q * p.price * 100) / 100;
    lines.push({ id, qty: q, price: p.price, per: p.per, value });
    base += value;
  }
  base = Math.round(base * 100) / 100;
  const total = pay === "credit" ? Math.round(base * (1 + pricing.bonus / 100) * 100) / 100 : base;
  return { lines, base, bonusAmount: Math.round((total - base) * 100) / 100, total, min: pricing.min, bonusPct: pricing.bonus };
}

export function cleanIban(iban: string) {
  return normalizeIban(iban);
}

// ── eenvoudige rem tegen misbruik (één Railway-instantie, dus in het geheugen) ──

const g2 = globalThis as unknown as { __bulkRate?: Map<string, number[]> };
function hits(key: string, windowMs: number, max: number): boolean {
  const map = (g2.__bulkRate ??= new Map<string, number[]>());
  const now = Date.now();
  const list = (map.get(key) || []).filter((t) => now - t < windowMs);
  if (list.length >= max) { map.set(key, list); return false; }
  list.push(now);
  map.set(key, list);
  return true;
}

/** true = toegestaan. Per IP max 5 per 10 min en 20 per dag, per e-mail 3 per dag, alles samen 60 per uur. */
export function bulkRateLimit(ip: string, email: string): boolean {
  return hits("all", 60 * 60 * 1000, 60)
    && hits(`ip10:${ip}`, 10 * 60 * 1000, 5)
    && hits(`ipd:${ip}`, 24 * 60 * 60 * 1000, 20)
    && hits(`mail:${email}`, 24 * 60 * 60 * 1000, 3);
}
