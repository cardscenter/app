/**
 * Pakketprobleem melden (webshop, 2026-12-09), stap 2: de ingevulde melding met handtekening en foto's.
 * Multipart: `data` = JSON (claimSchema), foto's als `photo_OUTSIDE`, `photo_LABEL` enzovoort. Het token komt uit stap 1
 * en bewijst order en pakket. Alleen JPG: de webshop verkleint elke foto eerst in de browser (dan is de locatie er ook uit).
 */

import { NextRequest } from "next/server";
import { clientIp, webshopOrigin, webshopOriginRequired, webshopPreflight, webshopReply as reply } from "@/lib/webshop/cors";
import { claimRules, submitClaim, type ClaimPhoto } from "@/lib/webshop/parcel-claim";
import { MAX_PHOTOS, MAX_PHOTO_BYTES, PHOTO_KINDS, claimSchema, newReference, sniffImage, statementOutdated } from "@/lib/webshop/parcel-claim-core";
import { claimLocale } from "@/lib/webshop/parcel-claim-text";
import { hits } from "@/lib/webshop/rate-limit";
import { marketPrefix } from "@/lib/webshop/restock-core";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HOUR = 3600_000, MAX_BODY = 20 * 1024 * 1024;
const STATUS = { expired: 401, notfound: 404, exists: 409, items: 400, photos: 400 } as const;

export function OPTIONS(req: NextRequest) {
  return webshopPreflight(webshopOrigin(req.headers.get("origin")));
}

export async function POST(req: NextRequest) {
  const origin = webshopOrigin(req.headers.get("origin"));
  if (!origin && webshopOriginRequired) return reply(null, 403, { ok: false, error: "origin" });
  const size = Number(req.headers.get("content-length"));
  if (!size || size > MAX_BODY) return reply(origin, 413, { ok: false, error: "large" });
  if (!hits(`claim-send:${clientIp(req.headers)}`, HOUR, 20)) return reply(origin, 429, { ok: false, error: "rate" });

  let form: FormData, raw: unknown;
  try { form = await req.formData(); raw = JSON.parse(String(form.get("data"))); } catch { return reply(origin, 400, { ok: false, error: "json" }); }
  const parsed = claimSchema.safeParse(raw);
  if (!parsed.success) return reply(origin, 400, { ok: false, error: "invalid", fields: parsed.error.issues.map((i) => ({ field: i.path.join("."), reason: i.message })) });
  const d = parsed.data;
  if (d.website || (d.elapsed != null && d.elapsed < 4000)) {
    console.warn("[parcel-claim] genegeerd (honeypot/te snel)", { elapsed: d.elapsed });
    return reply(origin, 200, { ok: true, reference: newReference(), mailed: true, receivedUrl: null });
  }
  if (statementOutdated(d)) return reply(origin, 409, { ok: false, error: "outdated", rules: claimRules(claimLocale(d.locale)) });

  const photos: ClaimPhoto[] = [];
  for (const kind of PHOTO_KINDS) {
    for (const f of form.getAll(`photo_${kind}`)) {
      if (typeof f === "string" || f.size > MAX_PHOTO_BYTES || photos.length >= MAX_PHOTOS) return reply(origin, 400, { ok: false, error: "photos" });
      const data = new Uint8Array(await f.arrayBuffer());
      if (sniffImage(data) !== "image/jpeg") return reply(origin, 400, { ok: false, error: "photos" });
      photos.push({ kind, data });
    }
  }

  const shop = origin?.startsWith("https://") ? origin : "https://cards-center.nl";
  try {
    const r = await submitClaim(d, photos, `${shop}${marketPrefix(d.root)}`);
    if (!r.ok) return reply(origin, STATUS[r.error], { ...r });
    console.log("[parcel-claim] ontvangen", { reference: r.reference, kind: d.kind, photos: photos.length, customerMailed: r.mailed });
    return reply(origin, 200, { ...r });
  } catch (err) {
    console.error("[parcel-claim] insturen mislukt:", (err as Error).message);
    return reply(origin, 503, { ok: false, error: "unavailable" });
  }
}
