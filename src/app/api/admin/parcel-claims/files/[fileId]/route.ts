import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { prisma } from "@/lib/prisma";
import { getPrivateFile } from "@/lib/private-files";

// Foto's en ondertekende verklaringen van pakketmeldingen: alleen voor admins (met 2FA), nooit in een cache.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const missing = () => NextResponse.json({ error: "Not found" }, { status: 404, headers: { "Cache-Control": "no-store" } });

export async function GET(_req: NextRequest, { params }: { params: Promise<{ fileId: string }> }) {
  try { await requireAdmin(); } catch { return missing(); }
  const file = await prisma.parcelClaimFile.findUnique({ where: { id: (await params).fileId }, include: { claim: { select: { reference: true } } } });
  const data = file && (await getPrivateFile(file.key));
  if (!file || !data) return missing();
  const name = `${file.claim.reference}-${file.kind.toLowerCase()}.${file.contentType === "application/pdf" ? "pdf" : "jpg"}`;
  return new NextResponse(new Uint8Array(data), {
    headers: { "Content-Type": file.contentType, "Content-Disposition": `inline; filename="${name}"`, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
  });
}
