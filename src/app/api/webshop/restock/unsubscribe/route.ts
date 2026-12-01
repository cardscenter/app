/**
 * Afmelden voor voorraadmeldingen van de webshop (link en List-Unsubscribe in de voorraadmail), 2026-12-02.
 * GET = iemand klikt de link: alle actieve meldingen van dat adres uit + korte pagina in de taal van de klant.
 * POST = one-click-afmelding van de mailclient (RFC 8058).
 * Token = HMAC over het e-mailadres (restock-core.ts), dus geen login nodig.
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { cancelRestockForEmail } from "@/lib/webshop/restock";
import { restockLocale, verifyRestockUnsubscribeToken } from "@/lib/webshop/restock-core";
import { renderRestockUnsubscribePage } from "@/lib/webshop/restock-email";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function contextFor(email: string | null) {
  if (!email) return { locale: restockLocale(null), shopBase: "https://cards-center.nl" };
  const last = await prisma.webshopRestockRequest.findFirst({
    where: { email },
    orderBy: { updatedAt: "desc" },
    select: { locale: true, shopBase: true },
  });
  return { locale: restockLocale(last?.locale), shopBase: last?.shopBase ?? "https://cards-center.nl" };
}

export async function GET(req: NextRequest) {
  const email = verifyRestockUnsubscribeToken(req.nextUrl.searchParams.get("t") || "");
  const ctx = await contextFor(email);
  if (email) await cancelRestockForEmail(email);
  return new NextResponse(renderRestockUnsubscribePage(ctx.locale, Boolean(email), ctx.shopBase), {
    status: email ? 200 : 400,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
  });
}

export async function POST(req: NextRequest) {
  const email = verifyRestockUnsubscribeToken(req.nextUrl.searchParams.get("t") || "");
  if (!email) return NextResponse.json({ ok: false }, { status: 400 });
  await cancelRestockForEmail(email);
  return NextResponse.json({ ok: true });
}
