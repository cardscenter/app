import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { buildClaimDossier } from "@/lib/webshop/parcel-claim-dossier";

// Claimdossier (zip) voor XCover: verklaring, orderoverzicht, foto's, claim.json en claimtekst. Alleen voor admins, nooit in een cache.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const missing = () => NextResponse.json({ error: "Not found" }, { status: 404, headers: { "Cache-Control": "no-store" } });

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try { await requireAdmin(); } catch { return missing(); }
  const dossier = await buildClaimDossier((await params).id);
  if (!dossier) return missing();
  return new NextResponse(new Uint8Array(dossier.data), {
    headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${dossier.filename}"`, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
  });
}
