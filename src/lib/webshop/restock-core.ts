/**
 * Voorraadmeldingen webshop (2026-12-02): pure helpers zonder database of Shopify, zodat ze los te testen zijn.
 * De rest staat in restock.ts (server-only).
 */
import { createHmac, timingSafeEqual } from "crypto";
import { dayKey, shopWallClockToUtc } from "@/lib/shop-events/format";

export type RestockLocale = "nl" | "en" | "de";

/** Tijdstip van de dagelijkse mail, winkeltijd (Europe/Amsterdam). */
export const RESTOCK_DIGEST_TIME = "19:30";
/** Meldingen ouder dan dit (zonder voorraad, of al afgerond/afgemeld) worden opgeruimd. */
export const RESTOCK_RETENTION_DAYS = 365;
/** Hoeveel actieve meldingen één e-mailadres tegelijk mag hebben (rem tegen misbruik). */
export const RESTOCK_MAX_ACTIVE_PER_EMAIL = 200;

export function restockLocale(raw?: string | null): RestockLocale {
  const l = (raw || "").toLowerCase().slice(0, 2);
  return l === "en" || l === "de" ? l : "nl";
}

/**
 * Markt-prefix van de webshop (Shopify.routes.root, bv. "/" of "/de-de/") → nette vorm zonder slash aan het eind
 * ("" of "/de-de"). Alles wat er niet uitziet als een taal-/marktprefix wordt "".
 */
export function marketPrefix(root?: string | null): string {
  const m = (root || "").trim().match(/^(\/[a-z]{2}(?:-[a-z]{2})?)\/?$/i);
  return m ? m[1].toLowerCase() : "";
}

/** Eerstvolgende 19:30 winkeltijd na `now` (zomer- en wintertijd via shopWallClockToUtc). */
export function nextRestockDigestAt(now: Date = new Date(), time = RESTOCK_DIGEST_TIME): Date {
  const today = dayKey(now);
  const at = shopWallClockToUtc(today, time);
  if (at && at.getTime() > now.getTime()) return at;
  const [y, m, d] = today.split("-").map(Number);
  const tomorrow = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
  return shopWallClockToUtc(tomorrow, time) ?? new Date(now.getTime() + 24 * 3600_000);
}

export interface RestockRowLike {
  id: string;
  email: string;
  locale: string;
  shopBase: string;
  variantId: string;
  updatedAt: Date;
}

export interface RestockGroup<R extends RestockRowLike> {
  email: string;
  locale: RestockLocale;
  shopBase: string;
  rows: R[];
}

/**
 * Groepeer de meldingen die weer op voorraad zijn per e-mailadres: één mail per adres.
 * Taal en markt komen van de meest recente melding; per variant maar één regel.
 */
export function groupRestockByEmail<R extends RestockRowLike>(rows: R[]): RestockGroup<R>[] {
  const byEmail = new Map<string, R[]>();
  for (const r of rows) {
    const list = byEmail.get(r.email) ?? [];
    if (!list.some((x) => x.variantId === r.variantId)) list.push(r);
    byEmail.set(r.email, list);
  }
  return [...byEmail.entries()].map(([email, list]) => {
    const newest = list.reduce((a, b) => (b.updatedAt > a.updatedAt ? b : a));
    return { email, locale: restockLocale(newest.locale), shopBase: newest.shopBase, rows: list };
  });
}

// ── afmeldlink: HMAC over het e-mailadres (stateless, blijft altijd geldig) ──

function secret() {
  const s = process.env.AUTH_SECRET;
  if (!s) throw new Error("AUTH_SECRET ontbreekt (nodig voor afmeldlinks)");
  return s;
}

function sign(email: string) {
  return createHmac("sha256", secret()).update(`webshop-restock:${email.toLowerCase()}`).digest();
}

export function createRestockUnsubscribeToken(email: string): string {
  return `${Buffer.from(email.toLowerCase()).toString("base64url")}.${sign(email).toString("base64url")}`;
}

export function verifyRestockUnsubscribeToken(token: string): string | null {
  const parts = (token || "").split(".");
  if (parts.length !== 2) return null;
  try {
    const email = Buffer.from(parts[0], "base64url").toString();
    if (!email.includes("@")) return null;
    const expected = sign(email);
    const given = Buffer.from(parts[1], "base64url");
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
    return email;
  } catch {
    return null;
  }
}

/** Nette titel uit een handle als Shopify (tijdelijk) niet bereikbaar is: "charizard-ex-svp-056" → "Charizard Ex Svp 056". */
export function titleFromHandle(handle: string) {
  return handle.split("-").filter(Boolean).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ").slice(0, 200) || handle;
}
