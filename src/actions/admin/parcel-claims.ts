"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin";
import { logAdminAction } from "@/lib/admin-audit";
import { refreshClaimTracking, resendClaimCustomerMail, sendClaimUpdate } from "@/lib/webshop/parcel-claim";
import { CLAIM_STATUSES, isClosedStatus } from "@/lib/webshop/parcel-claim-core";

/** Admin: pakketmeldingen van de webshop (2026-12-09). De klant krijgt alleen mail als je zelf een bericht typt. */

const PATH = "/[locale]/dashboard/admin/pakketmeldingen";
const refresh = () => { revalidatePath(PATH, "page"); revalidatePath(`${PATH}/[id]`, "page"); };

const updateSchema = z.object({
  id: z.string().min(1).max(50),
  status: z.enum(CLAIM_STATUSES),
  note: z.string().trim().max(5000),
  message: z.string().trim().max(3000),
});

export async function updateParcelClaim(input: unknown) {
  const { adminId } = await requireAdmin();
  const parsed = updateSchema.safeParse(input);
  if (!parsed.success) return { error: "Ongeldige invoer" };
  const d = parsed.data, c = await prisma.parcelClaim.findUnique({ where: { id: d.id } });
  if (!c || c.purgedAt) return { error: "Deze melding bestaat niet meer of is al opgeruimd" };
  const closed = isClosedStatus(d.status);
  try {
    await prisma.parcelClaim.update({
      where: { id: c.id },
      data: { status: d.status, internalNote: d.note || null, openKey: closed ? null : `${c.orderId}/${c.parcelKey}`, closedAt: closed ? (c.closedAt ?? new Date()) : null },
    });
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") return { error: "Voor dit pakket loopt al een andere melding. Sluit die eerst." };
    throw e;
  }
  let mailError = false, note = d.note;
  if (d.message) {
    try {
      await sendClaimUpdate(c, d.message);
      const when = new Intl.DateTimeFormat("nl-NL", { timeZone: "Europe/Amsterdam", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }).format(new Date());
      note = [d.note, `Gemaild op ${when}:\n${d.message}`].filter(Boolean).join("\n\n");
      await prisma.parcelClaim.update({ where: { id: c.id }, data: { internalNote: note } });
    } catch (err) {
      mailError = true;
      console.error("[parcel-claim] bericht aan klant mislukt:", c.reference, (err as Error).message);
    }
  }
  await logAdminAction({ adminId, action: "UPDATE_PARCEL_CLAIM", targetType: "PARCEL_CLAIM", targetId: c.id, metadata: { reference: c.reference, from: c.status, to: d.status, mailed: Boolean(d.message) && !mailError } });
  refresh();
  return mailError ? { error: "De melding is opgeslagen, maar de mail aan de klant is niet verstuurd. Probeer het opnieuw." } : { success: true as const, note };
}

export async function refreshParcelClaim(id: string) {
  await requireAdmin();
  const ok = await refreshClaimTracking(String(id));
  refresh();
  return ok ? { success: true as const } : { error: "Sendcloud gaf geen nieuwe gegevens voor deze code" };
}

export async function resendParcelClaimMail(id: string) {
  const { adminId } = await requireAdmin();
  let ok = false;
  try { ok = await resendClaimCustomerMail(String(id)); } catch (err) { console.error("[parcel-claim] opnieuw mailen mislukt:", (err as Error).message); }
  if (!ok) return { error: "De mail is niet verstuurd. Probeer het later opnieuw." };
  await logAdminAction({ adminId, action: "MAIL_PARCEL_CLAIM", targetType: "PARCEL_CLAIM", targetId: String(id) });
  refresh();
  return { success: true as const };
}
