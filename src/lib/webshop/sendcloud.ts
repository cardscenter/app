import "server-only";
import type { TrackEvent } from "./parcel-claim-core";

/**
 * Trackinghistorie uit Sendcloud (API v3, alleen lezen), gebruikt bij pakketmeldingen van de webshop (2026-12-09).
 * Sleutels staan als SENDCLOUD_PUBLIC_KEY en SENDCLOUD_SECRET_KEY in Railway. Zonder sleutel, bij een onbekende code of
 * bij een storing is het antwoord null; de melding gaat dan verder met wat Shopify weet.
 */

const URL_BASE = "https://panel.sendcloud.sc/api/v3/parcels/tracking/";
const TIMEOUT_MS = 5000, CACHE_MS = 5 * 60_000;

export interface SendcloudTracking { events: TrackEvent[]; isMailBox: boolean | null; isToServicePoint: boolean | null; expected: string | null }

export const isSendcloudConfigured = () => Boolean(process.env.SENDCLOUD_PUBLIC_KEY && process.env.SENDCLOUD_SECRET_KEY);

const g = globalThis as unknown as { __sendcloud?: Map<string, { at: number; data: SendcloudTracking | null }> };
const cache = (g.__sendcloud ??= new Map());

interface Raw { events?: TrackEvent[] | null; details?: { is_mail_box?: boolean | null; is_to_service_point?: boolean | null; expected_delivery_date?: string | null } | null }

export async function getSendcloudTracking(code: string, { fresh = false } = {}): Promise<SendcloudTracking | null> {
  if (!isSendcloudConfigured() || !/^[A-Za-z0-9-]{6,40}$/.test(code)) return null;
  const hit = cache.get(code);
  if (!fresh && hit && Date.now() - hit.at < CACHE_MS) return hit.data;
  try {
    const basic = Buffer.from(`${process.env.SENDCLOUD_PUBLIC_KEY!.trim()}:${process.env.SENDCLOUD_SECRET_KEY!.trim()}`).toString("base64");
    const res = await fetch(URL_BASE + encodeURIComponent(code), { headers: { Authorization: `Basic ${basic}`, Accept: "application/json" }, signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
    if (!res.ok && res.status !== 404) throw new Error(`status ${res.status}`);
    let data: SendcloudTracking | null = null;
    if (res.ok) {
      const j = (await res.json()) as Raw & { data?: Raw }, r = j.data ?? j, d = r.details;
      const events = (Array.isArray(r.events) ? r.events : []).filter((e) => e && !Number.isNaN(Date.parse(e.event_at)));
      data = { events, isMailBox: d?.is_mail_box ?? null, isToServicePoint: d?.is_to_service_point ?? null, expected: d?.expected_delivery_date ?? null };
    }
    if (cache.size > 500) cache.clear();
    cache.set(code, { at: Date.now(), data });
    return data;
  } catch (err) {
    console.error("[sendcloud] tracking ophalen mislukt:", (err as Error).message);
    return null;
  }
}
