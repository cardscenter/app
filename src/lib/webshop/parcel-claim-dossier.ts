import "server-only";
import { strToU8, zipSync } from "fflate";
import { PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { prisma } from "@/lib/prisma";
import { getPrivateFile } from "@/lib/private-files";
import { claimView, ensureContentValue, loadClaimParcel, type ClaimItem, type ClaimView } from "./parcel-claim";
import { INSURED_FROM_EUR, isInsured, refundAfter, type PhotoKind, type TrackState } from "./parcel-claim-core";
import { claimAddress, trackStep } from "./parcel-claim-email";
import { embedClaimAssets, wrapPdfText } from "./parcel-claim-pdf";
import { CLAIM_TEXT } from "./parcel-claim-text";
import { shopifyGraphql } from "./shopify-admin";

/**
 * Claimdossier van een pakketmelding (2026-12-11): één zip met alles voor een verzekeringsclaim bij XCover, die we voor
 * brievenbuspakjes rechtstreeks bij XCover indienen (via Sendcloud kan dat niet). Inhoud: de ondertekende verklaring, de
 * foto's, een orderoverzicht als bewijs van waarde, claim.json met alle gegevens (voor de skill xcover-claim) en een
 * omschrijving van wat er gebeurd is in het Nederlands en Engels. Alleen voor admins.
 */

const ORDER = `query ClaimDossierOrder($id: ID!) { order(id: $id) { name createdAt currencyCode
  subtotalPriceSet { shopMoney { amount } } totalShippingPriceSet { shopMoney { amount } } totalPriceSet { shopMoney { amount } }
  shippingLines(first: 3) { nodes { title } } } }`;
interface RawOrder { name: string; createdAt: string; currencyCode: string; subtotalPriceSet: Money; totalShippingPriceSet: Money; totalPriceSet: Money; shippingLines: { nodes: { title: string }[] } }
type Money = { shopMoney: { amount: string } };
const amount = (m: Money) => Number(m.shopMoney.amount);

const TZ = "Europe/Amsterdam";
const fmt = (d: Date | string | null | undefined, locale = "nl-NL", time = false) =>
  d ? new Intl.DateTimeFormat(locale, { timeZone: TZ, day: "numeric", month: "long", year: "numeric", ...(time ? { hour: "2-digit", minute: "2-digit" } : {}) }).format(new Date(d)) : null;
const euro = (n: number) => new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR" }).format(n);
const eur = (n: number) => new Intl.NumberFormat("en-GB", { style: "currency", currency: "EUR" }).format(n);

const TYPE_EN = { MAILBOX: "letterbox parcel", PARCEL: "parcel", PICKUP: "parcel to a pick-up point", REGISTERED: "registered parcel", UNKNOWN: "parcel" } as const;
const TO_NL = { mailbox: "in de brievenbus", neighbour: "bij de buren", point: "bij een afhaalpunt" } as const;
const TO_EN = { mailbox: "in the letterbox", neighbour: "with the neighbours", point: "at a pick-up point" } as const;
const STATE_EN: Record<TrackState, string> = {
  NOT_SHIPPED: "not shipped yet", ANNOUNCED: "label created", IN_TRANSIT: "in transit", AT_POINT: "ready at a pick-up point", OUT_FOR_DELIVERY: "out for delivery", DELIVERED: "delivered",
  RETURNING: "on its way back to sender", PROBLEM: "problem reported by the carrier", UNKNOWN: "unknown",
};

export interface DossierItem { title: string; qty: number; unitPrice: number | null; total: number | null }

/** Wat er gebeurd is, voor het omschrijvingsveld van de claim. */
export function claimNarrative(c: ClaimView, x: { value: number | null; claimedValue: number | null; photoCount: number }): { nl: string; en: string } {
  const t = c.track, carrier = c.carrierName, track = c.trackingNumber ?? "(onbekend)";
  const shippedNl = fmt(c.shippedAt), shippedEn = fmt(c.shippedAt, "en-GB");
  const delivNl = t.deliveredAt ? `op ${fmt(t.deliveredAt, "nl-NL", true)}${t.deliveredTo ? ` ${TO_NL[t.deliveredTo]}` : ""}` : null;
  const delivEn = t.deliveredAt ? `on ${fmt(t.deliveredAt, "en-GB", true)}${t.deliveredTo ? ` ${TO_EN[t.deliveredTo]}` : ""}` : null;
  const lastNl = t.at ? `${trackStep({ state: t.state, at: t.at }).label.toLowerCase()} (${fmt(t.at, "nl-NL", true)})` : "onbekend";
  const lastEn = t.at ? `${STATE_EN[t.state] ?? "unknown"} (${fmt(t.at, "en-GB", true)})` : "unknown";
  const nl: string[] = [`Zending ${track} (${carrier}, ${CLAIM_TEXT.nl.type[c.parcelType].toLowerCase()}) is op ${shippedNl} verzonden naar onze klant in ${c.city}, bestelling ${c.orderName}.`];
  const en: string[] = [`Shipment ${track} (${carrier}, ${TYPE_EN[c.parcelType]}) was sent on ${shippedEn} to our customer in ${c.city}, order ${c.orderName}.`];
  const checksNl = c.checks.length ? ` De ontvanger heeft dit nagekeken: ${c.checks.map((k) => CLAIM_TEXT.nl.check[k].toLowerCase()).join("; ")}.` : "";
  const checksEn = c.checks.length ? ` The recipient checked: ${c.checks.map((k) => CLAIM_TEXT.en.check[k].toLowerCase()).join("; ")}.` : "";
  const items = c.items.map((i) => `${i.qty} x ${i.title}`).join(", ");
  if (c.kind === "NOT_RECEIVED") {
    nl.push(`Volgens de tracking is de zending ${delivNl ?? "bezorgd"}, maar de ontvanger heeft hem niet ontvangen.${checksNl} De ontvanger heeft een ondertekende verklaring van niet-ontvangst afgegeven (bijgevoegd).`);
    en.push(`According to the tracking the shipment was delivered ${delivEn ?? ""}, but the recipient did not receive it.${checksEn} The recipient has signed a statement of non-receipt (attached).`.replace("delivered  ,", "delivered,"));
  } else if (c.kind === "LOST") {
    nl.push(`De zending is niet aangekomen. De laatste status in de tracking is: ${lastNl}.${checksNl} De ontvanger heeft een ondertekende verklaring afgegeven (bijgevoegd).`);
    en.push(`The shipment has not arrived. The last tracking status is: ${lastEn}.${checksEn} The recipient has signed a statement (attached).`);
  } else if (c.kind === "DAMAGED") {
    nl.push(`De zending is ${delivNl ?? "bezorgd"}, maar de inhoud kwam beschadigd aan${items ? `: ${items}` : ""}. ${x.photoCount ? `Foto's van verpakking en schade zijn bijgevoegd. ` : ""}De ontvanger heeft een ondertekende verklaring afgegeven (bijgevoegd).`);
    en.push(`The shipment was delivered ${delivEn ?? ""}, but the contents arrived damaged${items ? `: ${items}` : ""}. ${x.photoCount ? "Photos of the packaging and the damage are attached. " : ""}The recipient has signed a statement (attached).`);
  } else if (c.kind === "MISSING") {
    nl.push(`De zending is ${delivNl ?? "bezorgd"}, maar er ontbrak inhoud${items ? `: ${items}` : ""}. De ontvanger heeft een ondertekende verklaring afgegeven (bijgevoegd).`);
    en.push(`The shipment was delivered ${delivEn ?? ""}, but contents were missing${items ? `: ${items}` : ""}. The recipient has signed a statement (attached).`);
  } else {
    nl.push("De klant heeft een verkeerd artikel ontvangen."); en.push("The customer received a wrong item.");
  }
  if (c.explanation) { nl.push(`Toelichting van de ontvanger: ${c.explanation}`); en.push(`Recipient's explanation (in their words): ${c.explanation}`); }
  const v = x.claimedValue ?? x.value;
  if (v != null) {
    nl.push(`De waarde van ${x.claimedValue != null && x.claimedValue !== x.value ? "de beschadigde of ontbrekende artikelen" : "de inhoud"} is ${euro(v)} (verkoopprijs, zonder verzendkosten; zie het orderoverzicht).`);
    en.push(`The value of ${x.claimedValue != null && x.claimedValue !== x.value ? "the damaged or missing items" : "the contents"} is ${eur(v)} (sales price, excluding shipping; see the order summary).`);
  }
  return { nl: nl.join(" ").replace(/ {2,}/g, " "), en: en.join(" ").replace(/ {2,}/g, " ").replace(/ \./g, ".").replace(/ ,/g, ",") };
}

async function renderOrderOverview(c: ClaimView, items: DossierItem[], order: RawOrder | null): Promise<Uint8Array> {
  const doc = await PDFDocument.create(), f = await embedClaimAssets(doc);
  doc.setTitle(`Orderoverzicht ${c.orderName}`); doc.setAuthor("Cards Center"); doc.setLanguage("nl-NL");
  const A4: [number, number] = [595.28, 841.89], M = 48, W = A4[0] - 2 * M, INK = rgb(0.125, 0.125, 0.125), GREY = rgb(0.4, 0.4, 0.4), LINE = rgb(0.85, 0.85, 0.85), RED = rgb(0.722, 0.098, 0.165);
  let page: PDFPage = doc.addPage(A4), y = A4[1] - 40;
  const ensure = (h: number) => { if (y - h < 60) { page = doc.addPage(A4); y = A4[1] - M; } };
  const text = (s: string, x: number, o: { font?: PDFFont; size?: number; color?: typeof INK; right?: boolean } = {}) => {
    const font = o.font ?? f.regular, size = o.size ?? 9.5, w = font.widthOfTextAtSize(s, size);
    page.drawText(s, { x: o.right ? x - w : x, y, size, font, color: o.color ?? INK });
  };
  const write = (s: string, o: { font?: PDFFont; size?: number; color?: typeof INK; width?: number; x?: number } = {}) => {
    const size = o.size ?? 9.5;
    for (const line of wrapPdfText(o.font ?? f.regular, s, size, o.width ?? W)) { ensure(size * 1.4); y -= size * 1.4; text(line, o.x ?? M, { ...o, size }); }
  };
  const rule = () => { y -= 6; page.drawLine({ start: { x: M, y }, end: { x: M + W, y }, thickness: 0.6, color: LINE }); y -= 4; };

  const lh = 40, lw = (f.logo.width / f.logo.height) * lh;
  page.drawImage(f.logo, { x: M, y: y - lh - 8, width: lw, height: lh });
  y -= 66;
  write("ORDEROVERZICHT", { font: f.anton, size: 24 });
  write("Order summary · Cards Center · cards-center.nl · info@cards-center.nl", { size: 9, color: GREY });
  y -= 8;
  const facts: [string, string][] = [
    ["Ordernummer / order", c.orderName], ["Besteld op / ordered", fmt(c.orderedAt) ?? "-"], ["Verzonden op / shipped", fmt(c.shippedAt) ?? "-"],
    ["Vervoerder / carrier", c.carrierName], ["Trackingcode", c.trackingNumber ?? "-"], ["Soort zending / type", `${CLAIM_TEXT.nl.type[c.parcelType]} / ${TYPE_EN[c.parcelType]}`],
    ["Ontvanger / recipient", `${c.fullName}, ${claimAddress(c)}`], ["Melding / report", `${c.reference} (${fmt(c.createdAt)})`],
  ];
  for (const [k, v] of facts) { ensure(16); const top = y; write(k, { color: GREY, size: 9 }); const after = y; y = top; write(v, { x: M + 170, width: W - 170 }); y = Math.min(y, after); }

  y -= 14; ensure(40);
  write("Inhoud van deze zending / contents of this shipment", { font: f.bold, size: 10.5, color: RED });
  y -= 4; ensure(16); y -= 13;
  text("Aantal", M, { font: f.bold, size: 9 }); text("Artikel", M + 50, { font: f.bold, size: 9 }); text("Stukprijs", M + W - 80, { font: f.bold, size: 9, right: true }); text("Totaal", M + W, { font: f.bold, size: 9, right: true });
  rule();
  for (const i of items) {
    const lines = wrapPdfText(f.regular, i.title, 9.5, W - 50 - 150);
    ensure(lines.length * 13 + 6); y -= 13;
    text(`${i.qty} x`, M); text(lines[0], M + 50);
    text(i.unitPrice == null ? "-" : euro(i.unitPrice), M + W - 80, { right: true }); text(i.total == null ? "-" : euro(i.total), M + W, { right: true });
    for (const l of lines.slice(1)) { y -= 13; text(l, M + 50); }
    y -= 3;
  }
  rule();
  const value = items.every((i) => i.total != null) ? items.reduce((n, i) => n + (i.total as number), 0) : null;
  ensure(16); y -= 13; text("Waarde inhoud / value of contents", M, { font: f.bold }); text(value == null ? "-" : euro(value), M + W, { font: f.bold, right: true });

  if (order) {
    y -= 20; ensure(70);
    write("Hele bestelling / whole order", { font: f.bold, size: 10.5, color: RED }); y -= 2;
    for (const [k, v] of [["Artikelen / items", amount(order.subtotalPriceSet)], [`Verzending / shipping${order.shippingLines.nodes[0] ? ` (${order.shippingLines.nodes[0].title})` : ""}`, amount(order.totalShippingPriceSet)], ["Totaal betaald / total paid", amount(order.totalPriceSet)]] as [string, number][]) {
      ensure(15); y -= 14; text(k, M); text(euro(v), M + W, { right: true });
    }
  }
  y -= 26; ensure(30);
  write(`Prijzen zijn verkoopprijzen in euro, inclusief btw en na kortingen, zoals vastgelegd in de bestelling in Shopify. Gemaakt op ${fmt(new Date(), "nl-NL", true)}.`, { size: 8, color: GREY });
  write("Prices are sales prices in euro, including VAT and after discounts, as recorded in the Shopify order.", { size: 8, color: GREY });
  return doc.save();
}

const PHOTO_NAME: Record<PhotoKind, string> = Object.fromEntries(Object.entries(CLAIM_TEXT.nl.photo).map(([k, v]) => [k, v.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")])) as Record<PhotoKind, string>;

/** Null als de melding niet bestaat of al is opgeruimd. */
export async function buildClaimDossier(id: string): Promise<{ filename: string; data: Uint8Array } | null> {
  const row = await prisma.parcelClaim.findUnique({ where: { id }, include: { files: { orderBy: { createdAt: "asc" } } } });
  if (!row || row.purgedAt) return null;
  const c = claimView(row), value = await ensureContentValue(row);
  const [parcel, order] = await Promise.all([
    loadClaimParcel(c.orderId, c.parcelKey).catch(() => null),
    shopifyGraphql<{ order: RawOrder | null }>(ORDER, { id: `gid://shopify/Order/${c.orderId}` }).then((r) => r.order).catch(() => null),
  ]);
  const items: DossierItem[] = (parcel?.items ?? []).map((i: ClaimItem) => ({ title: i.title, qty: i.qty, unitPrice: i.price, total: i.price == null ? null : Math.round(i.qty * i.price * 100) / 100 }));
  // bij schade of ontbrekende artikelen telt alleen wat de klant aanwees
  const claimed = c.items.length && c.kind !== "NOT_RECEIVED" && c.kind !== "LOST"
    ? c.items.map((i) => ({ ...i, price: i.price ?? parcel?.items.find((p) => p.id === i.id)?.price ?? null })) : null;
  const claimedValue = claimed && claimed.every((i) => i.price != null) ? Math.round(claimed.reduce((n, i) => n + i.qty * (i.price as number), 0) * 100) / 100 : null;

  const ref = c.reference, files: Record<string, Uint8Array> = {}, names: string[] = [];
  const add = (name: string, data: Uint8Array) => { files[name] = data; names.push(name); };
  const stored = await Promise.all(row.files.map(async (f) => ({ f, data: await getPrivateFile(f.key) })));
  const pdf = stored.find((x) => x.f.kind === "PDF");
  if (pdf?.data) add(`01-ontvangersverklaring-${ref}.pdf`, new Uint8Array(pdf.data));
  add(`02-orderoverzicht-${c.orderName.replace("#", "")}.pdf`, await renderOrderOverview(c, items, order));
  stored.filter((x) => x.f.kind !== "PDF" && x.data).forEach((x, i) => add(`03-foto-${i + 1}-${PHOTO_NAME[x.f.kind as PhotoKind] ?? "foto"}.jpg`, new Uint8Array(x.data!)));
  const photoCount = names.filter((n) => n.startsWith("03-")).length, story = claimNarrative(c, { value, claimedValue, photoCount });
  const until = refundAfter({ kind: c.kind, type: c.parcelType, createdAt: c.createdAt });

  const info = {
    reference: ref, kind: c.kind, kindLabel: CLAIM_TEXT.nl.kind[c.kind], status: c.status, reportedAt: c.createdAt.toISOString(),
    order: { name: c.orderName, id: c.orderId, orderedAt: c.orderedAt.toISOString(), itemsTotal: order ? amount(order.subtotalPriceSet) : null, shipping: order ? amount(order.totalShippingPriceSet) : null, totalPaid: order ? amount(order.totalPriceSet) : null, currency: order?.currencyCode ?? "EUR" },
    shipment: {
      carrier: c.carrierName, trackingNumber: c.trackingNumber, type: c.parcelType, typeLabel: CLAIM_TEXT.nl.type[c.parcelType], shippedAt: c.shippedAt?.toISOString() ?? null,
      deliveredAt: c.track.deliveredAt, deliveredTo: c.track.deliveredTo, lastStatus: c.track.state, lastStatusAt: c.track.at,
      tracking: c.track.steps.map((s) => ({ ...trackStep(s), state: s.state, iso: s.at })),
    },
    value: { contents: value, claimed: claimedValue, insured: isInsured(claimedValue ?? value), insuredFrom: INSURED_FROM_EUR, currency: "EUR" },
    contents: items, claimedItems: claimed,
    recipient: { name: c.fullName, street: c.street, houseNumber: c.houseNumber, addition: c.addition, postalCode: c.postalCode, city: c.city, country: c.country, email: c.email, phone: c.phone, addressMatchesOrder: c.addressCheck.verdict },
    statement: { signedAt: c.signedAt?.toISOString() ?? null, place: c.place, statements: c.statements.map((k) => CLAIM_TEXT.nl.statement[k]), checks: c.checks.map((k) => CLAIM_TEXT.nl.check[k]), explanation: c.explanation, version: c.statementVersion },
    refundAfter: until?.toISOString() ?? null,
    description: story,
    files: names,
  };
  add("claim.json", strToU8(JSON.stringify(info, null, 2)));
  add("claimtekst.txt", strToU8([
    `Claim ${ref} · ${c.orderName} · ${c.trackingNumber ?? ""}`, "", "NEDERLANDS", story.nl, "", "ENGLISH", story.en, "",
    "BESTANDEN / FILES", ...names.map((n) => `- ${n}`), "- claim.json (alle gegevens / all details)",
  ].join("\r\n")));
  return { filename: `claimdossier-${ref}.zip`, data: zipSync(files, { level: 6 }) };
}
