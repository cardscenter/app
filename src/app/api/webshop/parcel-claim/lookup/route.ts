/**
 * Pakketprobleem melden (webshop, 2026-12-09), stap 1: bestelling opzoeken met ordernummer en e-mailadres.
 * Antwoord: artikelen, pakketten met tracking en de teksten van de verklaring. Nooit het adres, want dat vult de klant
 * zelf in en vergelijken wij. Eén algemene fout als nummer en e-mailadres niet bij elkaar horen.
 */

import { NextRequest } from "next/server";
import { clientIp, webshopOrigin, webshopOriginRequired, webshopPreflight, webshopReply as reply } from "@/lib/webshop/cors";
import { claimRules, findClaimOrder, publicClaimOrder } from "@/lib/webshop/parcel-claim";
import { lookupSchema, normalizeOrderName } from "@/lib/webshop/parcel-claim-core";
import { claimLocale } from "@/lib/webshop/parcel-claim-text";
import { hits, unhit } from "@/lib/webshop/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HOUR = 3600_000, DAY = 24 * HOUR;

export function OPTIONS(req: NextRequest) {
  return webshopPreflight(webshopOrigin(req.headers.get("origin")));
}

export async function POST(req: NextRequest) {
  const origin = webshopOrigin(req.headers.get("origin"));
  if (!origin && webshopOriginRequired) return reply(null, 403, { ok: false, error: "origin" });
  let raw: unknown;
  try { raw = await req.json(); } catch { return reply(origin, 400, { ok: false, error: "json" }); }
  const parsed = lookupSchema.safeParse(raw);
  if (!parsed.success) return reply(origin, 400, { ok: false, error: "invalid", fields: parsed.error.issues.map((i) => i.path.join(".")) });
  const d = parsed.data, name = normalizeOrderName(d.order), locale = claimLocale(d.locale);
  if (!name || d.website) return reply(origin, 404, { ok: false, error: "notfound" });

  // Raden tegengaan: foute combinaties tellen streng. Een goede opzoeking (of een storing bij ons) halen we er weer af,
  // zodat een klant gerust door zijn bestellingen kan klikken. Vooraf tellen, anders glipt een salvo tegelijk erdoor.
  const ip = clientIp(req.headers);
  const wrong: [string, number, number][] = [[`claim-wrong:${ip}`, HOUR, 20], [`claim-wrong-day:${ip}`, DAY, 60], [`claim-wrong-order:${name}`, HOUR, 20]];
  const counted: string[] = [], undo = () => counted.splice(0).forEach(unhit);
  const allowed = hits(`claim-find:${ip}`, HOUR, 150) && wrong.every(([key, ms, max]) => hits(key, ms, max) && counted.push(key));
  if (!allowed) { undo(); return reply(origin, 429, { ok: false, error: "rate" }); }
  try {
    const order = await findClaimOrder(name, d.email);
    if (!order) return reply(origin, 404, { ok: false, error: "notfound" });
    undo();
    return reply(origin, 200, { ok: true, order: await publicClaimOrder(order, locale), rules: claimRules(locale) });
  } catch (err) {
    undo();
    console.error("[parcel-claim] opzoeken mislukt:", (err as Error).message);
    return reply(origin, 503, { ok: false, error: "unavailable" });
  }
}
