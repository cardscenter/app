/**
 * "Toch ontvangen" (link in de klantmail en op het eindscherm van de webshop), 2026-12-09.
 * GET toont alleen de vraag, want mailprogramma's openen links soms vanzelf. POST (de knop) sluit de melding.
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { markClaimReceived } from "@/lib/webshop/parcel-claim";
import { readClaimToken } from "@/lib/webshop/parcel-claim-core";
import { renderReceivedPage } from "@/lib/webshop/parcel-claim-email";
import { claimLocale } from "@/lib/webshop/parcel-claim-text";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const html = (body: string, status = 200) =>
  new NextResponse(body, { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex", "Referrer-Policy": "no-referrer" } });

async function load(req: NextRequest) {
  const token = req.nextUrl.searchParams.get("t") || "", id = readClaimToken("received", token)?.c;
  const c = id ? await prisma.parcelClaim.findUnique({ where: { id }, select: { id: true, reference: true, locale: true, shopBase: true, receivedAt: true, purgedAt: true } }) : null;
  return { token, claim: c && !c.purgedAt ? c : null, ctx: { locale: claimLocale(c?.locale), shopBase: c?.shopBase ?? "https://cards-center.nl" } };
}

export async function GET(req: NextRequest) {
  const { token, claim, ctx } = await load(req);
  if (!claim) return html(renderReceivedPage("invalid", ctx), 400);
  return html(renderReceivedPage(claim.receivedAt ? "done" : "ask", { ...ctx, reference: claim.reference, token }));
}

export async function POST(req: NextRequest) {
  const { claim, ctx } = await load(req);
  if (!claim || (await markClaimReceived(claim.id)) === "gone") return html(renderReceivedPage("invalid", ctx), 400);
  return html(renderReceivedPage("done", ctx));
}
