import "server-only";
import { NextResponse } from "next/server";

/**
 * Gedeelde CORS voor de publieke webshop-endpoints (bulkaanvraag, voorraadmelding):
 * alleen de domeinen van de Shopify-webshop mogen posten; in dev ook localhost.
 */

export const WEBSHOP_ALLOWED_ORIGINS = [
  "https://cards-center.nl",
  "https://www.cards-center.nl",
  "https://cards-center.eu",
  "https://www.cards-center.eu",
];

const DEV = process.env.NODE_ENV !== "production";

export function webshopOrigin(origin: string | null): string | null {
  if (!origin) return null;
  if (WEBSHOP_ALLOWED_ORIGINS.includes(origin)) return origin;
  if (DEV && /^http:\/\/localhost(:\d+)?$/.test(origin)) return origin;
  return null;
}

export function webshopCorsHeaders(origin: string | null) {
  const h: Record<string, string> = { "Cache-Control": "no-store", Vary: "Origin" };
  if (origin) {
    h["Access-Control-Allow-Origin"] = origin;
    h["Access-Control-Allow-Methods"] = "POST, OPTIONS";
    h["Access-Control-Allow-Headers"] = "Content-Type";
    h["Access-Control-Max-Age"] = "86400";
  }
  return h;
}

export const webshopReply = (origin: string | null, status: number, body: Record<string, unknown>) =>
  NextResponse.json(body, { status, headers: webshopCorsHeaders(origin) });

export function webshopPreflight(origin: string | null) {
  return new NextResponse(null, { status: origin ? 204 : 403, headers: webshopCorsHeaders(origin) });
}

/** In productie zonder geldig Origin weigeren; in dev mag curl zonder Origin. */
export const webshopOriginRequired = !DEV;

export function clientIp(headers: Headers) {
  return (headers.get("x-forwarded-for") || "").split(",")[0].trim() || "onbekend";
}
