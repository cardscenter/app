import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { sendEmail } from "@/lib/email/send-email";
import { getSiteUrl } from "@/lib/site-url";
import { getShopifyVariants, isShopifyConfigured, shopifyImageSized, type ShopifyVariantInfo } from "./shopify-admin";
import {
  RESTOCK_MAX_ACTIVE_PER_EMAIL, RESTOCK_RETENTION_DAYS,
  createRestockUnsubscribeToken, groupRestockByEmail, marketPrefix, restockLocale, titleFromHandle,
} from "./restock-core";
import { renderRestockEmail } from "./restock-email";
import { hits } from "./rate-limit";

/**
 * Voorraadmeldingen van de webshop cards-center.nl (2026-12-02).
 *
 * Bij een uitverkocht artikel staat in het Shopify-thema een knop "Melding" (assets/cc-restock.js in de repo
 * cards-center-website). Die post naar /api/webshop/restock: wij controleren via de Shopify Admin API dat het
 * artikel bestaat en echt uitverkocht is en bewaren de melding. Bij het aanzetten gaat er bewust geen mail uit
 * (besluit Youri). Elke avond om 19:30 winkeltijd draait `runRestockDigest` (job webshop-restock-digest):
 * per e-mailadres één mail met alles wat weer op voorraad is, daarna is die melding afgerond.
 */

export const RESTOCK_SHOP_EMAIL = "info@cards-center.nl";
const MAIL_PAUSE_MS = 600; // Resend: max ~2 verzoeken per seconde

export const restockRequestSchema = z.object({
  v: z.literal(1),
  email: z.string().trim().toLowerCase().email().max(160),
  variantId: z.string().regex(/^\d{1,20}$/),
  handle: z.string().trim().regex(/^[a-z0-9][a-z0-9-]{0,254}$/i),
  locale: z.string().max(10).optional(),
  root: z.string().max(20).optional(),
  /** "off" = nogmaals klikken op "Melding aan": alleen deze melding van dit adres uitzetten */
  action: z.enum(["on", "off"]).optional().default("on"),
  website: z.string().max(200).optional(),
  elapsed: z.number().optional(),
});
export type RestockRequestInput = z.infer<typeof restockRequestSchema>;

/** true = toegestaan. Per IP 20 per 10 min en 100 per dag, per e-mail 50 per dag, alles samen 500 per uur. */
export function restockRateLimit(ip: string, email: string) {
  return hits("restock:all", 60 * 60 * 1000, 500)
    && hits(`restock:ip10:${ip}`, 10 * 60 * 1000, 20)
    && hits(`restock:ipd:${ip}`, 24 * 60 * 60 * 1000, 100)
    && hits(`restock:mail:${email}`, 24 * 60 * 60 * 1000, 50);
}

export type SubscribeResult =
  | { ok: true; already: boolean }
  | { ok: false; error: "unknown" | "available" | "limit" };

/** Melding aanzetten (of opnieuw aanzetten na een eerdere mail of afmelding). Stuurt niets. */
export async function subscribeRestock(d: RestockRequestInput, shopOrigin: string): Promise<SubscribeResult> {
  const shopBase = `${shopOrigin}${marketPrefix(d.root)}`;
  const locale = restockLocale(d.locale);

  let info: ShopifyVariantInfo | undefined;
  if (isShopifyConfigured()) {
    try {
      info = (await getShopifyVariants([d.variantId])).get(d.variantId);
      if (!info) return { ok: false, error: "unknown" };
      if (info.available) return { ok: false, error: "available" };
    } catch (err) {
      // Shopify even niet bereikbaar: melding toch bewaren; de avondjob vult titel/foto later aan.
      console.warn("[webshop-restock] Shopify-check mislukt, melding toch bewaard:", (err as Error).message);
    }
  } else {
    console.warn("[webshop-restock] Shopify niet ingesteld (SHOPIFY_CLIENT_ID/SECRET): melding zonder controle bewaard");
  }

  const snapshot = {
    locale,
    shopBase,
    handle: info?.handle ?? d.handle.toLowerCase(),
    title: info?.title ?? titleFromHandle(d.handle),
    imageUrl: info?.imageUrl ?? null,
    productId: info?.productId ?? null,
  };

  const existing = await prisma.webshopRestockRequest.findUnique({
    where: { email_variantId: { email: d.email, variantId: d.variantId } },
    select: { id: true, notifiedAt: true, cancelledAt: true },
  });
  if (existing && !existing.notifiedAt && !existing.cancelledAt) {
    await prisma.webshopRestockRequest.update({ where: { id: existing.id }, data: snapshot });
    return { ok: true, already: true };
  }

  const active = await prisma.webshopRestockRequest.count({ where: { email: d.email, notifiedAt: null, cancelledAt: null } });
  if (active >= RESTOCK_MAX_ACTIVE_PER_EMAIL) return { ok: false, error: "limit" };

  if (existing) {
    // eerder gemaild of afgemeld: opnieuw aan, telt als nieuwe aanvraag
    await prisma.webshopRestockRequest.update({
      where: { id: existing.id },
      data: { ...snapshot, createdAt: new Date(), notifiedAt: null, cancelledAt: null },
    });
  } else {
    try {
      await prisma.webshopRestockRequest.create({ data: { email: d.email, variantId: d.variantId, ...snapshot } });
    } catch (err) {
      // twee klikken tegelijk: de andere was net eerder, dat is goed
      if ((err as { code?: string }).code !== "P2002") throw err;
    }
  }
  return { ok: true, already: false };
}

/**
 * Eén melding uitzetten (nogmaals klikken op "Melding aan" in de webshop). Geeft het aantal uitgezette rijen;
 * het endpoint antwoordt altijd ok, zodat niet af te leiden is of een adres een melding had.
 */
export async function unsubscribeRestock(email: string, variantId: string) {
  const r = await prisma.webshopRestockRequest.updateMany({
    where: { email: email.toLowerCase(), variantId, notifiedAt: null, cancelledAt: null },
    data: { cancelledAt: new Date() },
  });
  return r.count;
}

export interface RestockListItem {
  variantId: string;
  handle: string;
  title: string;
  imageUrl: string | null;
  shopBase: string;
  createdAt: string;
}

/**
 * Openstaande meldingen van een e-mailadres, voor de tab "Meldingen" op de wishlist van de webshop.
 * Alleen op te vragen met de sleutel (HMAC over het e-mailadres) die de browser bij het aanzetten terugkreeg.
 */
export async function listRestockForEmail(email: string): Promise<RestockListItem[]> {
  const rows = await prisma.webshopRestockRequest.findMany({
    where: { email: email.toLowerCase(), notifiedAt: null, cancelledAt: null },
    orderBy: { createdAt: "desc" },
    take: 200,
    select: { variantId: true, handle: true, title: true, imageUrl: true, shopBase: true, createdAt: true },
  });
  return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
}

/** Alle actieve meldingen van een e-mailadres uitzetten (afmeldlink). */
export async function cancelRestockForEmail(email: string) {
  const r = await prisma.webshopRestockRequest.updateMany({
    where: { email: email.toLowerCase(), notifiedAt: null, cancelledAt: null },
    data: { cancelledAt: new Date() },
  });
  return r.count;
}

export function restockUnsubscribeUrl(email: string) {
  return `${getSiteUrl()}/api/webshop/restock/unsubscribe?t=${encodeURIComponent(createRestockUnsubscribeToken(email))}`;
}

export interface RestockDigestResult {
  skipped?: string;
  active: number;
  variantsChecked: number;
  inStock: number;
  emailsSent: number;
  emailsFailed: number;
  itemsNotified: number;
  cleaned: number;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * De avondjob: wat weer op voorraad is per e-mailadres in één mail, daarna afgerond.
 * Race-veilig: eerst claimen (notifiedAt zetten waar die nog leeg is), dan mailen; mislukt de mail, dan terug.
 */
export async function runRestockDigest(opts: { pauseMs?: number } = {}): Promise<RestockDigestResult> {
  const pauseMs = opts.pauseMs ?? MAIL_PAUSE_MS;
  const res: RestockDigestResult = { active: 0, variantsChecked: 0, inStock: 0, emailsSent: 0, emailsFailed: 0, itemsNotified: 0, cleaned: 0 };

  // opruimen (privacy): oude meldingen zonder voorraad en oude afgeronde/afgemelde rijen
  const cutoff = new Date(Date.now() - RESTOCK_RETENTION_DAYS * 24 * 3600_000);
  res.cleaned = (await prisma.webshopRestockRequest.deleteMany({
    where: { OR: [{ createdAt: { lt: cutoff }, notifiedAt: null }, { notifiedAt: { lt: cutoff } }, { cancelledAt: { lt: cutoff } }] },
  })).count;

  const active = await prisma.webshopRestockRequest.findMany({
    where: { notifiedAt: null, cancelledAt: null },
    select: { id: true, email: true, locale: true, shopBase: true, variantId: true, handle: true, title: true, imageUrl: true, productId: true, updatedAt: true },
  });
  res.active = active.length;
  if (!active.length) return res;
  if (!isShopifyConfigured()) return { ...res, skipped: "Shopify niet ingesteld (SHOPIFY_CLIENT_ID/SECRET)" };

  const info = await getShopifyVariants(active.map((a) => a.variantId));
  res.variantsChecked = info.size;

  // snapshots bijwerken (titel/foto/handle kunnen in Shopify veranderd zijn), per variant één update
  const stale = new Map<string, ShopifyVariantInfo>();
  for (const a of active) {
    const v = info.get(a.variantId);
    if (v && (v.title !== a.title || v.handle !== a.handle || v.imageUrl !== a.imageUrl || v.productId !== a.productId)) stale.set(a.variantId, v);
  }
  for (const v of stale.values()) {
    await prisma.webshopRestockRequest.updateMany({
      where: { variantId: v.variantId, notifiedAt: null, cancelledAt: null },
      data: { title: v.title, handle: v.handle, imageUrl: v.imageUrl, productId: v.productId },
    });
  }

  const ready = active.filter((a) => {
    const v = info.get(a.variantId);
    return v && v.available && v.status === "ACTIVE";
  });
  res.inStock = ready.length;

  for (const group of groupRestockByEmail(ready)) {
    const ids = group.rows.map((r) => r.id);
    const stamp = new Date();
    const claim = await prisma.webshopRestockRequest.updateMany({
      where: { id: { in: ids }, notifiedAt: null, cancelledAt: null },
      data: { notifiedAt: stamp },
    });
    if (claim.count === 0) continue;
    // tussendoor afgemeld of al door een andere run geclaimd: alleen de rijen mailen die wij net claimden
    const claimedIds = claim.count === ids.length
      ? ids
      : (await prisma.webshopRestockRequest.findMany({ where: { id: { in: ids }, notifiedAt: stamp }, select: { id: true } })).map((r) => r.id);
    const rows = group.rows.filter((r) => claimedIds.includes(r.id));
    if (!rows.length) continue;

    const items = rows.map((r) => {
      const v = info.get(r.variantId)!;
      return { title: v.title, handle: v.handle, price: v.price, imageUrl: shopifyImageSized(v.imageUrl, 240) };
    });
    const unsubscribeUrl = restockUnsubscribeUrl(group.email);
    try {
      const mail = renderRestockEmail({ locale: group.locale, shopBase: group.shopBase, items, unsubscribeUrl });
      await sendEmail({
        to: group.email,
        subject: mail.subject,
        html: mail.html,
        text: mail.text,
        replyTo: RESTOCK_SHOP_EMAIL,
        headers: { "List-Unsubscribe": `<${unsubscribeUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
      });
      res.emailsSent++;
      res.itemsNotified += rows.length;
    } catch (err) {
      res.emailsFailed++;
      console.error("[webshop-restock] mail mislukt:", (err as Error).message);
      await prisma.webshopRestockRequest.updateMany({ where: { id: { in: claimedIds }, notifiedAt: stamp }, data: { notifiedAt: null } });
    }
    if (pauseMs) await sleep(pauseMs);
  }
  return res;
}

// ── admin-overzicht ────────────────────────────────────────────────────────

export interface RestockOverviewRow {
  variantId: string;
  title: string;
  handle: string;
  shopBase: string;
  imageUrl: string | null;
  waiting: number;
  oldest: Date;
  lastNotified: Date | null;
}

export async function getRestockOverview() {
  const since30 = new Date(Date.now() - 30 * 24 * 3600_000);
  const [active, notified, notified30, cancelled30] = await Promise.all([
    prisma.webshopRestockRequest.findMany({
      where: { notifiedAt: null, cancelledAt: null },
      select: { variantId: true, title: true, handle: true, shopBase: true, imageUrl: true, email: true, createdAt: true },
    }),
    prisma.webshopRestockRequest.groupBy({ by: ["variantId"], where: { notifiedAt: { not: null } }, _max: { notifiedAt: true } }),
    prisma.webshopRestockRequest.count({ where: { notifiedAt: { gte: since30 } } }),
    prisma.webshopRestockRequest.count({ where: { cancelledAt: { gte: since30 } } }),
  ]);
  const lastBy = new Map(notified.map((n) => [n.variantId, n._max.notifiedAt]));
  const rows = new Map<string, RestockOverviewRow>();
  for (const a of active) {
    const r = rows.get(a.variantId);
    if (r) {
      r.waiting++;
      if (a.createdAt < r.oldest) r.oldest = a.createdAt;
    } else {
      rows.set(a.variantId, {
        variantId: a.variantId, title: a.title, handle: a.handle, shopBase: a.shopBase.replace(/\/[a-z]{2}(-[a-z]{2})?$/, ""),
        imageUrl: a.imageUrl, waiting: 1, oldest: a.createdAt, lastNotified: lastBy.get(a.variantId) ?? null,
      });
    }
  }
  return {
    rows: [...rows.values()].sort((a, b) => b.waiting - a.waiting || a.oldest.getTime() - b.oldest.getTime()),
    activeCount: active.length,
    emailCount: new Set(active.map((a) => a.email)).size,
    notified30,
    cancelled30,
    shopifyConfigured: isShopifyConfigured(),
  };
}
