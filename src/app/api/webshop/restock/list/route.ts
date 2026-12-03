/**
 * Openstaande voorraadmeldingen opvragen voor de tab "Meldingen" op de wishlist van de webshop (2026-12-04).
 * POST { token } — de sleutel die de browser terugkreeg bij het aan- of uitzetten van een melding
 * (HMAC over het e-mailadres, zie restock-core.ts). Zonder geldige sleutel: niets.
 */

import { NextRequest } from "next/server";
import { z } from "zod";
import { clientIp, webshopOrigin, webshopOriginRequired, webshopPreflight, webshopReply as reply } from "@/lib/webshop/cors";
import { hits } from "@/lib/webshop/rate-limit";
import { listRestockForEmail } from "@/lib/webshop/restock";
import { verifyRestockUnsubscribeToken } from "@/lib/webshop/restock-core";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({ token: z.string().min(10).max(400) });

export function OPTIONS(req: NextRequest) {
  return webshopPreflight(webshopOrigin(req.headers.get("origin")));
}

export async function POST(req: NextRequest) {
  const origin = webshopOrigin(req.headers.get("origin"));
  if (!origin && webshopOriginRequired) return reply(null, 403, { ok: false, error: "origin" });

  const ip = clientIp(req.headers);
  if (!hits(`restock-list:ip:${ip}`, 10 * 60 * 1000, 60)) return reply(origin, 429, { ok: false, error: "rate" });

  let raw: unknown;
  try { raw = await req.json(); } catch { return reply(origin, 400, { ok: false, error: "json" }); }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) return reply(origin, 400, { ok: false, error: "invalid" });

  const email = verifyRestockUnsubscribeToken(parsed.data.token);
  if (!email) return reply(origin, 401, { ok: false, error: "token" });

  try {
    const items = await listRestockForEmail(email);
    return reply(origin, 200, { ok: true, items });
  } catch (err) {
    console.error("[webshop-restock] lijst ophalen mislukt:", (err as Error).message);
    return reply(origin, 500, { ok: false, error: "server" });
  }
}
