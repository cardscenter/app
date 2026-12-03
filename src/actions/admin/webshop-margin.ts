"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin";
import { logAdminAction } from "@/lib/admin-audit";
import { isShopifyConfigured } from "@/lib/webshop/shopify-admin";
import { syncPayoutSpecs } from "@/lib/webshop/payout-specs";

/** Admin: webshop-margeregeling (2026-12-04) — uitbetalingen per week, Cardmarket-inkoop per maand, overige inkoop. */

const PATH = "/dashboard/admin/webshop-marge";
const money = z.coerce.number().min(-1_000_000).max(1_000_000);

export async function syncPayoutsAction() {
  const { adminId } = await requireAdmin();
  if (!isShopifyConfigured()) return { error: "Shopify-koppeling staat uit (SHOPIFY_CLIENT_ID / SHOPIFY_CLIENT_SECRET)." };
  try {
    const r = await syncPayoutSpecs();
    if (r.updated > 0) {
      await logAdminAction({ adminId, action: "SYNC_PAYOUT_SPECS", targetType: "SHOPIFY_PAYOUT", metadata: r });
    }
    revalidatePath(PATH);
    return { success: true as const, ...r };
  } catch (e) {
    console.error("[webshop-marge] sync mislukt", e);
    return { error: e instanceof Error ? e.message : "Bijwerken mislukt" };
  }
}

const entrySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Kies een datum"),
  kind: z.enum(["BALANCE", "DEPOSIT"]),
  amount: money,
  note: z.string().trim().max(200).optional(),
});

/** Cardmarket-regel: een saldo op een datum of een storting vanaf de bank. */
export async function saveCardmarketEntry(input: unknown) {
  const { adminId } = await requireAdmin();
  const parsed = entrySchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Ongeldige invoer" };
  const d = parsed.data;
  if (d.kind === "DEPOSIT" && d.amount <= 0) return { error: "Een storting moet groter dan 0 zijn" };
  if (d.kind === "BALANCE" && d.amount < 0) return { error: "Een saldo kan niet negatief zijn" };
  const row = await prisma.cardmarketEntry.create({
    data: { date: new Date(`${d.date}T12:00:00Z`), kind: d.kind, amount: Math.round(d.amount * 100) / 100, note: d.note || null, createdById: adminId },
  });
  await logAdminAction({ adminId, action: "SAVE_CARDMARKET_ENTRY", targetType: "CARDMARKET_ENTRY", targetId: row.id, metadata: { date: d.date, kind: d.kind, amount: row.amount } });
  revalidatePath(PATH);
  return { success: true as const };
}

export async function deleteCardmarketEntry(id: string) {
  const { adminId } = await requireAdmin();
  const existing = await prisma.cardmarketEntry.findUnique({ where: { id } });
  if (!existing) return { error: "Regel niet gevonden" };
  await prisma.cardmarketEntry.delete({ where: { id } });
  await logAdminAction({ adminId, action: "DELETE_CARDMARKET_ENTRY", targetType: "CARDMARKET_ENTRY", targetId: id, metadata: { date: existing.date.toISOString().slice(0, 10), kind: existing.kind, amount: existing.amount } });
  revalidatePath(PATH);
  return { success: true as const };
}

const purchaseSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Kies een datum"),
  source: z.enum(["COLLECTION", "OTHER"]),
  description: z.string().trim().min(2, "Vul een omschrijving in").max(200),
  amount: z.coerce.number().positive("Bedrag moet groter dan 0 zijn").max(1_000_000),
});

export async function saveMarginPurchase(input: unknown) {
  const { adminId } = await requireAdmin();
  const parsed = purchaseSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Ongeldige invoer" };
  const d = parsed.data;
  const row = await prisma.marginPurchase.create({
    data: { date: new Date(`${d.date}T12:00:00Z`), source: d.source, description: d.description, amount: Math.round(d.amount * 100) / 100, createdById: adminId },
  });
  await logAdminAction({ adminId, action: "SAVE_MARGIN_PURCHASE", targetType: "MARGIN_PURCHASE", targetId: row.id, metadata: { date: d.date, amount: row.amount, source: d.source } });
  revalidatePath(PATH);
  return { success: true as const };
}

export async function deleteMarginPurchase(id: string) {
  const { adminId } = await requireAdmin();
  const existing = await prisma.marginPurchase.findUnique({ where: { id } });
  if (!existing) return { error: "Inkoop niet gevonden" };
  await prisma.marginPurchase.delete({ where: { id } });
  await logAdminAction({ adminId, action: "DELETE_MARGIN_PURCHASE", targetType: "MARGIN_PURCHASE", targetId: id, metadata: { amount: existing.amount, description: existing.description } });
  revalidatePath(PATH);
  return { success: true as const };
}
