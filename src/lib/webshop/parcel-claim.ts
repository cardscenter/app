import "server-only";
import { randomUUID } from "crypto";
import type { ParcelClaim } from "@prisma/client";
import { sendEmail } from "@/lib/email/send-email";
import { getAppUrl } from "@/lib/email/layout";
import { prisma } from "@/lib/prisma";
import { deletePrivateFile, getPrivateFile, putPrivateFile } from "@/lib/private-files";
import { BULK_NOTIFY_EMAIL, BULK_SHOP_EMAIL } from "./bulk-request";
import {
  CLAIM_KINDS, STATEMENT_CONFLICTS, carrierFrom, compareAddress, contentValueOf, createClaimToken, mayStillArrive, refundAfter, needsStatement, newReference, parcelTypeFrom, productCodeFromUrl,
  readClaimToken, requiredPhotos, statementsFor, summarizeEvents,
  type AddressCheck, type Carrier, type CheckKey, type ClaimInput, type ClaimKind, type OrderAddress, type ParcelType, type PhotoKind, type StatementKey, type TrackEvent, type TrackSummary,
} from "./parcel-claim-core";
import { renderClaimCustomerEmail, renderClaimReceivedShopEmail, renderClaimShopEmail, renderClaimUpdateEmail } from "./parcel-claim-email";
import { renderClaimPdf } from "./parcel-claim-pdf";
import { CLAIM_TEXT, STATEMENT_VERSION, claimLocale, mayStillArriveText, type ClaimLocale } from "./parcel-claim-text";
import { getSendcloudTracking } from "./sendcloud";
import { shopifyGraphql } from "./shopify-admin";

/**
 * Pakketprobleem melden via de webshop (2026-12-09): bestelling en tracking opzoeken, melding bewaren, mails versturen.
 * De regels staan in parcel-claim-core.ts. Het adres van de order gaat nooit naar de klant: die vult het zelf in en wij
 * vergelijken. Ook de trackinglink blijft binnen, want daar staat de postcode in.
 */

const ORDER_TTL = 2 * 3600_000, RECEIVED_TTL = 365 * 86_400_000;
export const CLAIM_RETENTION_DAYS = 365;

// ── bestelling uit Shopify ──

const ORDER_FIELDS = `
  id name createdAt cancelledAt email requiresShipping displayFulfillmentStatus
  shippingAddress { name address1 address2 zip city countryCode: countryCodeV2 }
  billingAddress { name address1 address2 zip city countryCode: countryCodeV2 }
  shippingLines(first: 3) { nodes { title } }
  fulfillments(first: 10) { id status createdAt deliveredAt trackingInfo(first: 5) { company number url } events(first: 20) { nodes { status happenedAt } } }`;
const BY_NAME = `query ClaimOrder($q: String!) { orders(first: 3, query: $q) { nodes { ${ORDER_FIELDS} } } }`;
const BY_ID = `query ClaimOrderById($id: ID!) { order(id: $id) { ${ORDER_FIELDS} } }`;
const LINES = `query ClaimLines($id: ID!, $after: String) { fulfillment(id: $id) { fulfillmentLineItems(first: 100, after: $after) {
  pageInfo { hasNextPage endCursor } nodes { quantity lineItem { id title variantTitle requiresShipping image { url } discountedUnitPriceAfterAllDiscountsSet { shopMoney { amount } } } } } } }`;

interface RawOrder {
  id: string; name: string; createdAt: string; cancelledAt: string | null; email: string | null; requiresShipping: boolean; displayFulfillmentStatus: string;
  shippingAddress: OrderAddress | null; billingAddress: OrderAddress | null; shippingLines: { nodes: { title: string }[] };
  fulfillments: { id: string; status: string; createdAt: string; deliveredAt: string | null; trackingInfo: { company: string | null; number: string | null; url: string | null }[]; events: { nodes: { status: string; happenedAt: string }[] } }[];
}
interface RawLines { fulfillment: { fulfillmentLineItems: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: { quantity: number; lineItem: { id: string; title: string; variantTitle: string | null; requiresShipping: boolean; image: { url: string } | null; discountedUnitPriceAfterAllDiscountsSet: { shopMoney: { amount: string } } | null } }[] } } | null }

/** `price` = stukprijs na kortingen in euro (null als Shopify hem niet geeft). */
export interface ClaimItem { id: string; title: string; qty: number; image: string | null; price: number | null }
export interface ClaimParcel {
  key: string; number: string | null; url: string | null; carrier: Carrier; carrierName: string; type: ParcelType;
  shippedAt: string; track: TrackSummary; expected: string | null; items: ClaimItem[];
}
export interface ClaimOrder {
  id: string; name: string; createdAt: string; email: string; state: "OK" | "NOT_SHIPPED" | "DIGITAL" | "CANCELLED"; partial: boolean;
  shipping: OrderAddress | null; billing: OrderAddress | null; parcels: ClaimParcel[];
}

const priceOf = (a: string | undefined) => (a != null && Number.isFinite(Number(a)) ? Number(a) : null);
const num = (gid: string) => gid.split("/").pop()!.split("?")[0];
// er zit een klant te wachten: hooguit drie pogingen
const query = <T,>(q: string, v: Record<string, unknown>) => shopifyGraphql<T>(q, v, { attempts: 3 });

/** Shopify-statussen in dezelfde vorm als die van Sendcloud, zodat er één vertaling naar gewone taal is. */
const SHOPIFY_PHASE: Record<string, string> = {
  LABEL_PURCHASED: "announced", LABEL_PRINTED: "announced", CONFIRMED: "announced", CARRIER_PICKED_UP: "accepted", IN_TRANSIT: "in_transit", DELAYED: "in_transit",
  ATTEMPTED_DELIVERY: "attempted", OUT_FOR_DELIVERY: "in_delivery", READY_FOR_PICKUP: "pup", DELIVERED: "delivered",
};
function shopifyTrack(f: RawOrder["fulfillments"][number]): TrackSummary {
  const ev: TrackEvent[] = f.events.nodes.map((e) => ({ event_at: e.happenedAt, phase: SHOPIFY_PHASE[e.status] ?? null, exception: e.status === "FAILURE" ? "hold" : null }));
  if (f.deliveredAt && !ev.some((e) => e.phase === "delivered")) ev.push({ event_at: f.deliveredAt, phase: "delivered" });
  return summarizeEvents(ev);
}

async function linesOf(id: string): Promise<ClaimItem[]> {
  const out: ClaimItem[] = [];
  for (let after: string | null = null, page = 0; page < 10; page++) {
    const r: RawLines = await query<RawLines>(LINES, { id, after }), c = r.fulfillment?.fulfillmentLineItems;
    for (const { quantity, lineItem: l } of c?.nodes ?? []) if (l.requiresShipping && quantity > 0) {
      out.push({ id: num(l.id), title: [l.title, l.variantTitle !== "Default Title" && l.variantTitle].filter(Boolean).join(", "), qty: quantity, image: l.image?.url ?? null, price: priceOf(l.discountedUnitPriceAfterAllDiscountsSet?.shopMoney.amount) });
    }
    if (!c?.pageInfo.hasNextPage) break;
    after = c.pageInfo.endCursor;
  }
  return out;
}

async function buildOrder(o: RawOrder): Promise<ClaimOrder> {
  const shippingTitle = o.shippingLines.nodes.map((s) => s.title).join(" ");
  const groups = await Promise.all(o.fulfillments.filter((f) => f.status === "SUCCESS").map(async (f) => {
    const items = await linesOf(f.id);
    if (!items.length) return []; // alleen digitale codes
    const info = f.trackingInfo.length ? f.trackingInfo : [{ company: null, number: null, url: null }];
    return Promise.all(info.map(async (t, i): Promise<ClaimParcel> => {
      const number = t.number?.trim() || null, productCode = productCodeFromUrl(t.url), carrier = carrierFrom(t.company, productCode, number);
      const live = number ? await getSendcloudTracking(number) : null;
      const track = live?.events.length ? summarizeEvents(live.events) : null;
      return {
        key: `${num(f.id)}-${i + 1}`, number, url: t.url, carrier,
        carrierName: carrier === "POSTNL" ? "PostNL" : carrier === "DPD" ? "DPD" : t.company && !/^(andere|other|overig)/i.test(t.company) ? t.company : "Niet bekend",
        type: parcelTypeFrom({ productCode, shippingTitle, isMailBox: live?.isMailBox, isToServicePoint: live?.isToServicePoint }),
        shippedAt: f.createdAt, track: track && track.state !== "UNKNOWN" ? track : shopifyTrack(f), expected: live?.expected ?? null, items,
      };
    }));
  }));
  const parcels = groups.flat();
  return {
    id: num(o.id), name: o.name, createdAt: o.createdAt, email: (o.email ?? "").trim().toLowerCase(), partial: parcels.length > 0 && o.displayFulfillmentStatus === "PARTIALLY_FULFILLED",
    state: parcels.length ? "OK" : o.cancelledAt ? "CANCELLED" : !o.requiresShipping ? "DIGITAL" : "NOT_SHIPPED",
    shipping: o.shippingAddress, billing: o.billingAddress, parcels,
  };
}

/** `name` komt uit normalizeOrderName (alleen cijfers). Null als nummer en e-mailadres niet bij elkaar horen. */
export async function findClaimOrder(name: string, email: string): Promise<ClaimOrder | null> {
  const r = await query<{ orders: { nodes: RawOrder[] } }>(BY_NAME, { q: `name:"${name}"` });
  const o = r.orders.nodes.find((x) => x.name.toUpperCase() === name && x.email && x.email.trim().toLowerCase() === email);
  return o ? buildOrder(o) : null;
}

async function loadClaimOrder(id: string): Promise<ClaimOrder | null> {
  const r = await query<{ order: RawOrder | null }>(BY_ID, { id: `gid://shopify/Order/${id}` });
  return r.order ? buildOrder(r.order) : null;
}

/** Het pakket van een melding zoals het nu in Shopify staat (inhoud met prijzen). Null als het niet meer te vinden is. */
export async function loadClaimParcel(orderId: string, parcelKey: string): Promise<ClaimParcel | null> {
  return (await loadClaimOrder(orderId))?.parcels.find((p) => p.key === parcelKey) ?? null;
}

// ── wat de webshop te zien krijgt ──

export const receivedUrl = (claimId: string) => `${getAppUrl()}/api/webshop/parcel-claim/received?t=${createClaimToken("received", { c: claimId }, RECEIVED_TTL)}`;

/** Teksten van de verklaring en de regels per soort melding, zodat de webshop ze niet nog eens hoeft te kennen. */
export function claimRules(locale: ClaimLocale) {
  const t = CLAIM_TEXT[locale];
  return {
    version: STATEMENT_VERSION, conflicts: STATEMENT_CONFLICTS,
    text: { statement: t.statement, check: t.check, photo: t.photo, truthful: t.truthful, arrives: t.arrives },
    photos: Object.fromEntries(CLAIM_KINDS.map((k) => [k, { packaging: requiredPhotos(k, true), noPackaging: requiredPhotos(k, false) }])),
  };
}

export async function publicClaimOrder(o: ClaimOrder, locale: ClaimLocale) {
  const open = await prisma.parcelClaim.findMany({ where: { orderId: o.id, openKey: { not: null } }, select: { id: true, parcelKey: true, reference: true, kind: true, createdAt: true } });
  return {
    name: o.name, createdAt: o.createdAt, state: o.state, partial: o.partial,
    parcels: o.parcels.map((p) => {
      const c = open.find((x) => x.parcelKey === p.key);
      return {
        key: p.key, number: p.number, carrierName: p.carrierName, type: p.type, typeLabel: CLAIM_TEXT[locale].type[p.type], shippedAt: p.shippedAt, track: p.track, expected: p.expected, items: p.items,
        statements: Object.fromEntries(CLAIM_KINDS.map((k) => [k, statementsFor(k, p.type)])),
        mayStillArrive: mayStillArriveText(locale, p.carrier),
        token: createClaimToken("order", { o: o.id, p: p.key }, ORDER_TTL),
        open: c ? { reference: c.reference, kind: c.kind, createdAt: c.createdAt.toISOString(), receivedUrl: mayStillArrive(c.kind as ClaimKind) ? receivedUrl(c.id) : null } : null,
      };
    }),
  };
}

// ── melding als leesbaar geheel ──

export type ClaimView = Omit<ParcelClaim, "kind" | "locale" | "carrier" | "parcelType" | "track" | "addressCheck" | "checks" | "statements" | "items"> & {
  kind: ClaimKind; locale: ClaimLocale; carrier: Carrier; parcelType: ParcelType; track: TrackSummary; addressCheck: AddressCheck;
  checks: CheckKey[]; statements: StatementKey[]; items: { id: string; title: string; qty: number; price?: number | null }[];
};
export function claimView(c: ParcelClaim): ClaimView {
  return {
    ...c, kind: c.kind as ClaimKind, locale: claimLocale(c.locale), carrier: c.carrier as Carrier, parcelType: c.parcelType as ParcelType,
    track: JSON.parse(c.track), addressCheck: JSON.parse(c.addressCheck), checks: JSON.parse(c.checks), statements: JSON.parse(c.statements), items: JSON.parse(c.items),
  };
}

// ── insturen ──

export interface ClaimPhoto { kind: PhotoKind; data: Uint8Array }
export type SubmitResult =
  | { ok: true; reference: string; mailed: boolean; receivedUrl: string | null; refundAfter: string | null }
  | { ok: false; error: "expired" | "notfound" | "items" | "photos" }
  | { ok: false; error: "exists"; reference: string };

const isUniqueError = (e: unknown) => (e as { code?: string })?.code === "P2002";

export async function submitClaim(d: ClaimInput, photos: ClaimPhoto[], shopBase: string, now = new Date()): Promise<SubmitResult> {
  const token = readClaimToken("order", d.token, now.getTime());
  if (!token) return { ok: false, error: "expired" };
  if (requiredPhotos(d.kind, d.hasPackaging).some((k) => !photos.some((p) => p.kind === k))) return { ok: false, error: "photos" };
  const openKey = `${token.o}/${token.p}`;
  const running = () => prisma.parcelClaim.findUnique({ where: { openKey }, select: { reference: true } });
  const before = await running();
  if (before) return { ok: false, error: "exists", reference: before.reference };

  const order = await loadClaimOrder(token.o), parcel = order?.parcels.find((p) => p.key === token.p);
  if (!order || !parcel) return { ok: false, error: "notfound" };
  // alleen artikelen die echt in dit pakket zaten, met de titel uit de order
  const items: ClaimView["items"] = [];
  for (const i of d.items) {
    const line = parcel.items.find((x) => x.id === i.id);
    if (!line || i.qty > line.qty || items.some((x) => x.id === i.id)) return { ok: false, error: "items" };
    items.push({ id: line.id, title: line.title, qty: i.qty, price: line.price });
  }

  const signed = needsStatement(d.kind), reference = newReference(), locale = claimLocale(d.locale);
  const files: { kind: string; key: string; contentType: string; data: Uint8Array }[] = [];
  const file = (kind: string, ext: "jpg" | "pdf", contentType: string, data: Uint8Array) => files.push({ kind, key: `private/parcel/${reference}/${randomUUID()}.${ext}`, contentType, data });
  if (signed) {
    file("PDF", "pdf", "application/pdf", await renderClaimPdf({
      reference, locale, kind: d.kind, orderName: order.name, orderedAt: new Date(order.createdAt), shippedAt: new Date(parcel.shippedAt), trackingNumber: parcel.number,
      carrierName: parcel.carrierName, isPostnl: parcel.carrier === "POSTNL", parcelType: parcel.type, fullName: d.fullName, street: d.street, houseNumber: d.houseNumber, addition: d.addition,
      postalCode: d.postalCode, city: d.city, country: d.country, email: order.email, phone: d.phone, statements: d.statements, checks: d.checks, items, wasOpened: d.wasOpened,
      hasPackaging: d.hasPackaging, explanation: d.explanation, place: d.place!, signedAt: now, signature: d.signature, photos,
    }));
  }
  for (const p of photos) file(p.kind, "jpg", "image/jpeg", p.data);

  const undo = () => Promise.allSettled(files.map((f) => deletePrivateFile(f.key)));
  let row: ParcelClaim;
  try {
    await Promise.all(files.map((f) => putPrivateFile(f.key, f.data, f.contentType)));
    row = await prisma.parcelClaim.create({
      data: {
        reference, openKey, kind: d.kind, locale, shopBase, orderId: order.id, orderName: order.name, orderedAt: new Date(order.createdAt), parcelKey: parcel.key, shippedAt: new Date(parcel.shippedAt),
        trackingNumber: parcel.number, trackingUrl: parcel.url, carrier: parcel.carrier, carrierName: parcel.carrierName, parcelType: parcel.type,
        track: JSON.stringify(parcel.track), trackCheckedAt: now, deliveredAt: parcel.track.deliveredAt ? new Date(parcel.track.deliveredAt) : null,
        email: order.email, fullName: d.fullName, street: d.street, houseNumber: d.houseNumber, addition: d.addition || null, postalCode: d.postalCode, city: d.city, country: d.country, phone: d.phone || null,
        addressCheck: JSON.stringify(compareAddress(d, order.shipping, order.billing)),
        checks: JSON.stringify(d.checks), statements: JSON.stringify(signed ? d.statements : []), statementVersion: signed ? STATEMENT_VERSION : null, items: JSON.stringify(items), contentValue: contentValueOf(parcel.items),
        wasOpened: d.wasOpened ?? null, hasPackaging: d.hasPackaging, explanation: d.explanation || null, receivedInstead: d.receivedInstead || null, place: signed ? d.place : null, signedAt: signed ? now : null,
        files: { create: files.map((f) => ({ kind: f.kind, key: f.key, contentType: f.contentType, size: f.data.length })) },
      },
    });
  } catch (e) {
    await undo();
    const other = isUniqueError(e) ? await running() : null; // twee keer tegelijk op versturen geklikt
    if (other) return { ok: false, error: "exists", reference: other.reference };
    throw e;
  }

  // de melding staat vast: een mislukte mail is zichtbaar in admin en houdt niets tegen
  const mailed = await mailClaimCustomer(row, files);
  await mailClaimShop({ ...row, customerMailedAt: mailed ? now : null }, files);
  const refund = refundAfter({ kind: d.kind, type: parcel.type, createdAt: row.createdAt });
  return { ok: true, reference, mailed, receivedUrl: mayStillArrive(d.kind) ? receivedUrl(row.id) : null, refundAfter: refund?.toISOString() ?? null };
}

/** Meldingen van voor 2026-12-11 hebben nog geen inhoudswaarde: die halen we één keer bij Shopify op. Null als dat niet lukt. */
export async function ensureContentValue(c: Pick<ParcelClaim, "id" | "orderId" | "parcelKey" | "contentValue" | "purgedAt">): Promise<number | null> {
  if (c.contentValue != null || c.purgedAt) return c.contentValue;
  try {
    const parcel = await loadClaimParcel(c.orderId, c.parcelKey), value = parcel ? contentValueOf(parcel.items) : null;
    if (value != null) await prisma.parcelClaim.updateMany({ where: { id: c.id, contentValue: null }, data: { contentValue: value } });
    return value;
  } catch (err) { console.error("[parcel-claim] waarde ophalen mislukt:", c.id, (err as Error).message); return null; }
}

// ── mails ──

type MailFile = { kind: string; contentType: string; data: Uint8Array };
const PDF_NAME: Record<ClaimLocale, string> = { nl: "ontvangersverklaring", en: "recipient-statement", de: "empfaengererklaerung" };
const MAX_ATTACHED = 15 * 1024 * 1024;

const pdfOf = (c: ParcelClaim, files: MailFile[], locale: ClaimLocale) =>
  files.filter((f) => f.kind === "PDF").map((f) => ({ filename: `${PDF_NAME[locale]}-${c.reference}.pdf`, content: Buffer.from(f.data), contentType: f.contentType }));

async function storedFiles(claimId: string): Promise<MailFile[]> {
  const rows = await prisma.parcelClaimFile.findMany({ where: { claimId }, orderBy: { createdAt: "asc" } });
  return Promise.all(rows.map(async (f) => {
    const data = await getPrivateFile(f.key);
    if (!data) throw new Error("Een bestand van deze melding kon niet worden opgehaald");
    return { kind: f.kind, contentType: f.contentType, data };
  }));
}

async function mailClaimCustomer(c: ParcelClaim, files: MailFile[]): Promise<boolean> {
  try {
    const v = claimView(c), m = renderClaimCustomerEmail(v, mayStillArrive(v.kind) ? receivedUrl(c.id) : null);
    await sendEmail({ to: c.email, ...m, replyTo: BULK_SHOP_EMAIL, attachments: pdfOf(c, files, v.locale) });
    await prisma.parcelClaim.update({ where: { id: c.id }, data: { customerMailedAt: new Date() } });
    return true;
  } catch (err) { console.error("[parcel-claim] klantmail mislukt:", c.reference, (err as Error).message); return false; }
}

async function mailClaimShop(c: ParcelClaim, files: MailFile[]): Promise<boolean> {
  try {
    const v = claimView(c), photos = files.filter((f) => f.kind !== "PDF"), small = photos.reduce((n, f) => n + f.data.length, 0) <= MAX_ATTACHED;
    const attachments = [...pdfOf(c, files, "nl"), ...(small ? photos.map((f, i) => ({ filename: `${c.reference}-foto-${i + 1}-${f.kind.toLowerCase()}.jpg`, content: Buffer.from(f.data), contentType: f.contentType })) : [])];
    await sendEmail({ to: BULK_NOTIFY_EMAIL, ...renderClaimShopEmail(v, photos.length), replyTo: c.email, attachments });
    await prisma.parcelClaim.update({ where: { id: c.id }, data: { shopMailedAt: new Date() } });
    return true;
  } catch (err) { console.error("[parcel-claim] winkelmail mislukt:", c.reference, (err as Error).message); return false; }
}

/** Admin: de bevestiging met de verklaring nog eens naar de klant. */
export async function resendClaimCustomerMail(id: string): Promise<boolean> {
  const c = await prisma.parcelClaim.findUnique({ where: { id } });
  return Boolean(c && !c.purgedAt) && mailClaimCustomer(c!, await storedFiles(id));
}

/** Admin: eigen bericht over de melding. Geeft een fout als het versturen mislukt. */
export async function sendClaimUpdate(c: ParcelClaim, message: string): Promise<void> {
  await sendEmail({ to: c.email, ...renderClaimUpdateEmail(claimView(c), message), replyTo: BULK_SHOP_EMAIL });
}

// ── na het insturen ──

/** Knop "Toch ontvangen": sluit een lopende melding. Was die al gesloten, dan moet de winkel het juist ook weten. */
export async function markClaimReceived(id: string, now = new Date()): Promise<"done" | "already" | "gone"> {
  const c = await prisma.parcelClaim.findUnique({ where: { id } });
  if (!c || c.purgedAt || !mayStillArrive(c.kind as ClaimKind)) return "gone";
  const first = await prisma.parcelClaim.updateMany({ where: { id, receivedAt: null }, data: { receivedAt: now } });
  if (!first.count) return "already";
  const closed = await prisma.parcelClaim.updateMany({ where: { id, closedAt: null }, data: { status: "RESOLVED", closedAt: now, openKey: null } });
  try {
    await sendEmail({ to: BULK_NOTIFY_EMAIL, ...renderClaimReceivedShopEmail(claimView(c), closed.count > 0), replyTo: c.email });
  } catch (err) { console.error("[parcel-claim] mail 'toch ontvangen' mislukt:", c.reference, (err as Error).message); }
  return "done";
}

/** Admin: tracking opnieuw ophalen. Een onbekend antwoord overschrijft nooit wat we al wisten. */
export async function refreshClaimTracking(id: string): Promise<boolean> {
  const c = await prisma.parcelClaim.findUnique({ where: { id }, select: { trackingNumber: true, purgedAt: true } });
  if (!c?.trackingNumber || c.purgedAt) return false;
  const live = await getSendcloudTracking(c.trackingNumber, { fresh: true }), track = live && summarizeEvents(live.events);
  if (!track || track.state === "UNKNOWN") return false;
  await prisma.parcelClaim.update({ where: { id }, data: { track: JSON.stringify(track), trackCheckedAt: new Date(), deliveredAt: track.deliveredAt ? new Date(track.deliveredAt) : null } });
  return true;
}

/** Nachtelijk: 12 maanden na sluiten verdwijnen bestanden en persoonsgegevens; kenmerk, order en uitkomst blijven. */
export async function cleanupParcelClaims(now = new Date()): Promise<{ purged: number; failed: number }> {
  const rows = await prisma.parcelClaim.findMany({
    where: { purgedAt: null, closedAt: { lt: new Date(now.getTime() - CLAIM_RETENTION_DAYS * 86_400_000) } },
    select: { id: true, reference: true, addressCheck: true, files: { select: { id: true, key: true } } }, take: 200,
  });
  let purged = 0, failed = 0;
  for (const c of rows) {
    try {
      for (const f of c.files) { await deletePrivateFile(f.key); await prisma.parcelClaimFile.delete({ where: { id: f.id } }); }
      const { verdict } = JSON.parse(c.addressCheck) as AddressCheck;
      await prisma.parcelClaim.update({
        where: { id: c.id },
        data: {
          purgedAt: now, email: "", fullName: "", street: "", houseNumber: "", addition: null, postalCode: "", city: "", country: "", phone: null, place: null, explanation: null, receivedInstead: null,
          internalNote: null, trackingNumber: null, trackingUrl: null, addressCheck: JSON.stringify({ verdict, fields: [], billingMatches: false } satisfies AddressCheck),
        },
      });
      purged++;
    } catch (err) { failed++; console.error("[parcel-claim] opruimen mislukt:", c.reference, (err as Error).message); }
  }
  return { purged, failed };
}
