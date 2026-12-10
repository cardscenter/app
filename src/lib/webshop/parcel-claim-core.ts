/**
 * Pakketprobleem melden via de webshop (2026-12-09): pure regels zonder database, Shopify of Sendcloud, zodat ze los te
 * testen zijn. De rest staat in parcel-claim.ts (server-only), de teksten van de verklaring in parcel-claim-text.ts.
 *
 * Besluiten Youri: geen wachttijd (melden kan altijd meteen), geen keuze voor een oplossing door de klant, voor een
 * brievenbuspakje start er geen onderzoek (daar is de verklaring van niet-ontvangst voor), en bij een niet-ontvangen
 * pakket tonen we altijd dat het nog bezorgd kan worden (PostNL scant soms te vroeg op "bezorgd").
 */
import { createHmac, randomInt, timingSafeEqual } from "crypto";
import { z } from "zod";
import { STATEMENT_VERSION } from "./parcel-claim-text";

// ── soorten meldingen ──

export const CLAIM_KINDS = ["NOT_RECEIVED", "LOST", "DAMAGED", "MISSING", "WRONG_ITEM"] as const;
export type ClaimKind = (typeof CLAIM_KINDS)[number];

/** Bij deze meldingen hoort een ondertekende verklaring. Een verkeerd artikel is onze fout, daar tekent niemand voor. */
export const needsStatement = (kind: ClaimKind) => kind !== "WRONG_ITEM";
/** Het pakket kan nog aankomen: altijd melden, in het formulier, op het eindscherm en in de mail. */
export const mayStillArrive = (kind: ClaimKind) => kind === "NOT_RECEIVED" || kind === "LOST";

export const CLAIM_STATUSES = ["NEW", "INVESTIGATING", "WAITING_CUSTOMER", "RESOLVED", "REJECTED"] as const;
export type ClaimStatus = (typeof CLAIM_STATUSES)[number];
export const isClosedStatus = (s: string) => s === "RESOLVED" || s === "REJECTED";

/** De regels van het PostNL-formulier, in dezelfde volgorde, plus `missing`. */
export const STATEMENT_KEYS = ["damaged", "signed", "notReceived", "notSigned", "unknownHandwriting", "missing"] as const;
export type StatementKey = (typeof STATEMENT_KEYS)[number];

/** Paren die niet samen waar kunnen zijn. */
export const STATEMENT_CONFLICTS: [StatementKey, StatementKey][] = [
  ["notReceived", "damaged"], ["notReceived", "missing"], ["notReceived", "signed"],
  ["signed", "notSigned"], ["signed", "unknownHandwriting"],
];

export function statementConflict(keys: readonly StatementKey[]): [StatementKey, StatementKey] | null {
  return STATEMENT_CONFLICTS.find(([a, b]) => keys.includes(a) && keys.includes(b)) ?? null;
}

/** Deze regel moet de klant zelf aanvinken, anders past de verklaring niet bij de melding. */
export const REQUIRED_STATEMENT: Record<ClaimKind, StatementKey | null> = {
  NOT_RECEIVED: "notReceived", LOST: "notReceived", DAMAGED: "damaged", MISSING: "missing", WRONG_ITEM: null,
};

/** Voor een brievenbuspakje tekent niemand. Kennen we het type niet, dan is het meestal ook een brievenbuspakje. */
const SIGNATURE_STATEMENTS: StatementKey[] = ["signed", "notSigned", "unknownHandwriting"];
const canBeSigned = (type: ParcelType) => type !== "MAILBOX" && type !== "UNKNOWN";

/** De regels die op de PDF staan, aangevinkt of niet: zonder de regels over tekenen als die niet van toepassing zijn. */
export const printedStatements = (type: ParcelType): StatementKey[] => STATEMENT_KEYS.filter((k) => canBeSigned(type) || !SIGNATURE_STATEMENTS.includes(k));

/** Welke regels de klant te zien krijgt. */
export function statementsFor(kind: ClaimKind, type: ParcelType): StatementKey[] {
  if (kind === "WRONG_ITEM") return [];
  const main: StatementKey[] = kind === "DAMAGED" || kind === "MISSING" ? ["damaged", "missing"] : ["notReceived"];
  if (!canBeSigned(type)) return main;
  if (kind === "LOST") return [...main, "notSigned"];
  return kind === "NOT_RECEIVED" ? [...main, "notSigned", "unknownHandwriting"] : [...main, "signed", "notSigned"];
}

/** Wat de klant eerst heeft nagekeken bij "bezorgd, niet ontvangen". */
export const CHECK_KEYS = ["mailbox", "household", "neighbours", "pickupPoint"] as const;
export type CheckKey = (typeof CHECK_KEYS)[number];

// ── foto's ──

export const PHOTO_KINDS = ["OUTSIDE", "LABEL", "INSIDE", "DAMAGE", "CONTENT"] as const;
export type PhotoKind = (typeof PHOTO_KINDS)[number];
export const MAX_PHOTOS = 8;
export const MAX_PHOTO_BYTES = 4 * 1024 * 1024;

/** Verplichte foto's. Ontbreekt er iets, dan kijkt de winkel dat na in de voorraad en zijn foto's niet nodig. Is de verpakking al weg, dan vragen we alleen wat er nog wel te fotograferen is. */
export function requiredPhotos(kind: ClaimKind, hasPackaging: boolean): PhotoKind[] {
  const box: PhotoKind[] = hasPackaging ? ["OUTSIDE", "LABEL", "INSIDE"] : [];
  if (kind === "DAMAGED") return [...box, "DAMAGE"];
  return kind === "WRONG_ITEM" ? ["CONTENT"] : [];
}

/** Echt bestandstype aan de eerste bytes, niet aan wat de browser zegt. Alleen JPG en PNG passen in de PDF. */
export function sniffImage(b: Uint8Array): "image/jpeg" | "image/png" | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length > 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((x, i) => b[i] === x)) return "image/png";
  return null;
}

// ── pakkettype en tracking ──

export type ParcelType = "MAILBOX" | "PARCEL" | "PICKUP" | "REGISTERED" | "UNKNOWN";
export type Carrier = "POSTNL" | "DPD" | "OTHER";

/** Productcode uit de Sendcloud-link in de Shopify-order, bv. "postnl:brievenbus". */
export function productCodeFromUrl(url?: string | null): string | null {
  try { return new URL(url || "").searchParams.get("shipping_product_code")?.toLowerCase() || null; } catch { return null; }
}

export function carrierFrom(company?: string | null, productCode?: string | null, number?: string | null): Carrier {
  const s = `${company ?? ""} ${productCode ?? ""}`.toLowerCase();
  if (s.includes("postnl")) return "POSTNL";
  if (s.includes("dpd")) return "DPD";
  return /^3S[A-Z0-9]{9,16}$/i.test((number ?? "").trim()) ? "POSTNL" : "OTHER";
}

export function parcelTypeFrom(x: { productCode?: string | null; shippingTitle?: string | null; isMailBox?: boolean | null; isToServicePoint?: boolean | null }): ParcelType {
  const code = (x.productCode ?? "").split(":").pop() ?? "", title = (x.shippingTitle ?? "").toLowerCase();
  if (x.isMailBox || /brievenbus|mailbox/.test(code)) return "MAILBOX";
  if (/aangetekend|registered|einschreiben/.test(title) || /aangetekend|registered/.test(code)) return "REGISTERED";
  if (x.isToServicePoint || /pakjegemak|service.?point/.test(code) || /servicepunt|pakketpunt/.test(title)) return "PICKUP";
  // "Standaard Pakket PostNL" is in de webshop ook de naam voor een brievenbuspakje: de titel zegt dus niets over het type
  return code && code !== "small" || x.isMailBox === false ? "PARCEL" : "UNKNOWN";
}

export type TrackState = "NOT_SHIPPED" | "ANNOUNCED" | "IN_TRANSIT" | "OUT_FOR_DELIVERY" | "AT_POINT" | "DELIVERED" | "RETURNING" | "PROBLEM" | "UNKNOWN";
export type DeliveredTo = "mailbox" | "neighbour" | "point" | null;

/** Gebeurtenis van Sendcloud (API v3), nieuwste eerst. */
export interface TrackEvent { event_at: string; event_type?: string | null; phase?: string | null; exception?: string | null; sub_status?: string | null; description?: string | null }

const PHASE: Record<string, TrackState> = {
  no_label: "NOT_SHIPPED", announcing: "ANNOUNCED", announced: "ANNOUNCED", ready_to_send: "ANNOUNCED", labelled: "ANNOUNCED",
  dropped: "IN_TRANSIT", accepted: "IN_TRANSIT", sorted: "IN_TRANSIT", in_transit: "IN_TRANSIT", customs: "IN_TRANSIT", attempted: "IN_TRANSIT",
  in_delivery: "OUT_FOR_DELIVERY", pup: "AT_POINT", delivered: "DELIVERED", delivery_forced: "DELIVERED",
};
const EXCEPTION: Record<string, TrackState> = {
  returned_sender: "RETURNING", refused: "RETURNING", dropoff_expiration: "RETURNING", pup_expiration: "AT_POINT",
  missing: "PROBLEM", damaged: "PROBLEM", off_radar: "PROBLEM", address_error: "PROBLEM", hold: "PROBLEM", claimable: "PROBLEM",
  delay_unknown: "IN_TRANSIT", delivery_delay: "IN_TRANSIT", handover_delay: "IN_TRANSIT", sorting_delay: "IN_TRANSIT", customs_issue: "IN_TRANSIT",
};

const real = (s?: string | null) => Boolean(s && s !== "none" && s !== "unknown");
function eventState(e: TrackEvent): TrackState | null {
  if (e.event_type === "claim" || e.event_type === "internal") return null;
  return (real(e.phase) ? PHASE[e.phase!] : real(e.exception) ? EXCEPTION[e.exception!] : null) ?? null;
}

export interface TrackSummary { state: TrackState; at: string | null; deliveredTo: DeliveredTo; deliveredAt: string | null; steps: { state: TrackState; at: string }[] }

/** Van ruwe gebeurtenissen naar één status plus een korte tijdlijn (nieuwste eerst, dubbele achter elkaar samengevoegd). */
export function summarizeEvents(events: TrackEvent[]): TrackSummary {
  const list = events.map((e) => ({ e, s: eventState(e) })).filter((x): x is { e: TrackEvent; s: TrackState } => x.s !== null)
    .sort((a, b) => Date.parse(b.e.event_at) - Date.parse(a.e.event_at));
  const steps: TrackSummary["steps"] = [];
  for (const { e, s } of list) {
    const last = steps[steps.length - 1];
    if (last?.state === s) last.at = e.event_at; // bij gelijke stappen telt het eerste moment
    else steps.push({ state: s, at: e.event_at });
  }
  const top = list[0];
  if (!top) return { state: "UNKNOWN", at: null, deliveredTo: null, deliveredAt: null, steps: [] };
  const wasAtPoint = list.some((x) => x.s === "AT_POINT"), sub = top.e.sub_status ?? "";
  const deliveredTo: DeliveredTo = top.s !== "DELIVERED" ? null : sub === "mailbox" ? "mailbox" : sub === "neighbour" ? "neighbour" : wasAtPoint ? "point" : null;
  return { state: top.s, at: top.e.event_at, deliveredTo, deliveredAt: top.s === "DELIVERED" ? steps[0].at : null, steps: steps.slice(0, 6) };
}

// ── adresvergelijking ──

export interface ClaimAddress { fullName: string; street: string; houseNumber: string; addition?: string; postalCode: string; city: string; country: string }
export interface OrderAddress { name?: string | null; address1?: string | null; address2?: string | null; zip?: string | null; city?: string | null; countryCode?: string | null }
export type AddressField = "country" | "postalCode" | "houseNumber" | "addition" | "street" | "city" | "name";
export interface AddressCheck {
  /** MATCH = gelijk, MINOR = alleen naam, straat of plaats anders geschreven, DIFFERENT = ander adres, NO_ADDRESS = order zonder adres. */
  verdict: "MATCH" | "MINOR" | "DIFFERENT" | "NO_ADDRESS";
  fields: { field: AddressField; given: string; order: string }[];
  /** Het ingevulde adres wijkt af van het verzendadres, maar is wel het factuuradres. */
  billingMatches: boolean;
}

const plain = (s?: string | null) => (s ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ß/g, "ss");
const alnum = (s?: string | null) => plain(s).replace(/[^a-z0-9]/g, "");
const normAddition = (s?: string | null) => alnum(plain(s).replace(/\b(bus|bte|boite|box|nr|no|toev|huisnummer)\b\.?/g, ""));
const normStreet = (s?: string | null) => alnum(plain(s).replace(/str\.?(?=\s|$)/g, "straat").replace(/strasse\b/g, "straat").replace(/\b(sint|st)\b\.?/g, "st"));

/** Straat, nummer en toevoeging uit de vrije adresregels van Shopify ("Dorpsstraat 12 bus 3", "Plein 1944 7a", "12" op regel 2). */
export function splitStreet(address1?: string | null, address2?: string | null): { street: string; houseNumber: string; addition: string } {
  const a = (address1 ?? "").trim().replace(/\s+/g, " "), b = (address2 ?? "").trim().replace(/\s+/g, " ");
  const parse = (s: string) => {
    // het laatste losse getal is het huisnummer, met daarachter hooguit een korte toevoeging
    const m = /^(.*?\D)[\s,]*\b(\d{1,5})(?:\s*[-/]?\s*((?:(?:bus|bte|box|nr|toev)\.?\s*)?[a-z0-9]{1,5}(?:[\s-][a-z0-9]{1,3})?))?$/i.exec(s);
    if (!m) return null;
    return { street: m[1].replace(/[\s,]+$/, ""), houseNumber: m[2], addition: (m[3] ?? "").trim() };
  };
  // "Plein 1944 7": zonder toevoeging lezen heeft voorrang als het laatste woord zelf een getal is en het vorige een jaartal
  const year = /^(.*\b1[89]\d{2}|.*\b20\d{2})\s+(\d{1,5})\s*([a-z]{0,3})$/i.exec(a);
  if (year) return { street: year[1], houseNumber: year[2], addition: [year[3], b].filter(Boolean).join(" ") };
  const p = parse(a);
  if (p) return { ...p, addition: [p.addition, b].filter(Boolean).join(" ") };
  // "Kerkstraat 9 Achterhuis": een los woord achter het enige getal
  const w = /^(\D+?)[\s,]+(\d{1,5})[\s,]+(\D{1,40})$/.exec(a);
  if (w) return { street: w[1], houseNumber: w[2], addition: [w[3], b].filter(Boolean).join(" ") };
  const n = /^(\d{1,5})\s*[-/]?\s*(.{0,10})$/.exec(b);
  return n ? { street: a, houseNumber: n[1], addition: n[2].trim() } : { street: a, houseNumber: "", addition: b };
}

function distance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}
const close = (a: string, b: string) => a === b || (Math.min(a.length, b.length) >= 5 && distance(a, b) <= (Math.max(a.length, b.length) > 10 ? 2 : 1));

const PARTICLES = new Set(["van", "de", "der", "den", "het", "ter", "ten", "von", "zu", "la", "le", "du", "el"]);
function sameName(a: string, b: string) {
  const words = (s: string) => plain(s).split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !PARTICLES.has(w));
  const A = words(a), B = words(b);
  return A.length > 0 && B.length > 0 && close(A[A.length - 1], B[B.length - 1]) || alnum(a) === alnum(b);
}

function diff(c: ClaimAddress, o: OrderAddress): AddressCheck["fields"] {
  const s = splitStreet(o.address1, o.address2), out: AddressCheck["fields"] = [];
  const add = (field: AddressField, same: boolean, given?: string | null, order?: string | null) => { if (!same) out.push({ field, given: given || "(leeg)", order: order || "(leeg)" }); };
  add("country", !o.countryCode || alnum(c.country) === alnum(o.countryCode), c.country, o.countryCode);
  add("postalCode", alnum(c.postalCode) === alnum(o.zip), c.postalCode, o.zip);
  // "12a" in één veld telt hetzelfde als 12 met toevoeging a
  const num = /^\s*(\d+)\s*[-/]?\s*(.*)$/.exec(c.houseNumber), givenNum = num?.[1] ?? c.houseNumber, givenAdd = [num?.[2], c.addition].filter(Boolean).join(" ");
  add("houseNumber", alnum(givenNum) === alnum(s.houseNumber), givenNum, s.houseNumber);
  add("addition", normAddition(givenAdd) === normAddition(s.addition), givenAdd, s.addition);
  add("street", close(normStreet(c.street), normStreet(s.street)), c.street, s.street);
  add("city", close(alnum(c.city), alnum(o.city)), c.city, o.city);
  add("name", sameName(c.fullName, o.name ?? ""), c.fullName, o.name);
  return out;
}

const HARD: AddressField[] = ["country", "postalCode", "houseNumber", "addition"];
/** Een weggelaten omschrijving ("Achterhuis", een bedrijfsnaam) is geen ander adres; een weggelaten "a" of "bus 3" kan dat wel zijn. */
const onlyWords = (f: AddressCheck["fields"][number]) => f.field === "addition" && [f.given, f.order].includes("(leeg)") && /^\D*$/.test(f.given + f.order) && normAddition((f.given + f.order).replace("(leeg)", "")).length > 4;
const isHard = (f: AddressCheck["fields"][number]) => HARD.includes(f.field) && !onlyWords(f);

export function compareAddress(c: ClaimAddress, shipping: OrderAddress | null, billing?: OrderAddress | null): AddressCheck {
  if (!shipping?.address1) return { verdict: "NO_ADDRESS", fields: [], billingMatches: false };
  const fields = diff(c, shipping), hard = fields.some(isHard);
  const billingMatches = hard && Boolean(billing?.address1) && !diff(c, billing!).some(isHard);
  return { verdict: !fields.length ? "MATCH" : hard ? "DIFFERENT" : "MINOR", fields, billingMatches };
}

// ── handtekening ──

/** Lijnen in een vlak van 1000 breed. We krijgen de getekende punten zelf, geen plaatje. */
export type Strokes = [number, number][][];
export type SignatureProblem = "empty" | "small" | "simple" | null;
export const SIGNATURE_WIDTH = 1000;
export const SIGNATURE_MAX_HEIGHT = 700;

/** Laat punten weg die minder dan `tol` van de lijn liggen (Douglas-Peucker), zodat een trillende hand niet als bocht telt. */
function simplify(s: [number, number][], tol: number): [number, number][] {
  if (s.length < 3) return s;
  const keep = new Set([0, s.length - 1]), todo = [[0, s.length - 1]];
  while (todo.length) {
    const [i, j] = todo.pop()!, [ax, ay] = s[i], dx = s[j][0] - ax, dy = s[j][1] - ay, l2 = dx * dx + dy * dy;
    let far = 0, at = -1;
    for (let k = i + 1; k < j; k++) {
      const t = l2 ? Math.max(0, Math.min(1, ((s[k][0] - ax) * dx + (s[k][1] - ay) * dy) / l2)) : 0;
      const d = Math.hypot(s[k][0] - ax - t * dx, s[k][1] - ay - t * dy);
      if (d > far) { far = d; at = k; }
    }
    if (far > tol) { keep.add(at); todo.push([i, at], [at, j]); }
  }
  return s.filter((_, i) => keep.has(i));
}

/**
 * Houdt een punt, streep, vinkje, kruisje of rondje tegen. Het bewijst niet wie er tekende. Dezelfde regels staan in
 * assets/cc-pakket.js van de webshop; wijzig ze samen.
 */
export function signatureProblem(strokes: Strokes): SignatureProblem {
  const pts = strokes.flat();
  if (pts.length < 2) return "empty";
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
  let length = 0, turning = 0;
  for (const s of strokes) {
    const r = simplify(s, 8);
    for (let i = 1; i < r.length; i++) {
      length += Math.hypot(r[i][0] - r[i - 1][0], r[i][1] - r[i - 1][1]);
      if (i < 2) continue;
      const a = Math.atan2(r[i - 1][1] - r[i - 2][1], r[i - 1][0] - r[i - 2][0]), b = Math.atan2(r[i][1] - r[i - 1][1], r[i][0] - r[i - 1][0]);
      let d = Math.abs(b - a); if (d > Math.PI) d = 2 * Math.PI - d;
      turning += d;
    }
  }
  if (w < 120 || h < 40 || length < 350) return "small";
  return turning < 7 ? "simple" : null;
}

// ── termijnen (hulp voor de winkel, geen blokkade voor de klant) ──

const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);
const weekday = (d: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Amsterdam", weekday: "short" }).format(d);
/** n dagen verder, zondagen tellen niet mee. Feestdagen slaan we niet over: dan zitten we hooguit een dag te vroeg. */
export function addDeliveryDays(from: Date, n: number): Date {
  let d = from;
  for (let left = n; left > 0;) { d = addDays(d, 1); if (weekday(d) !== "Sun") left--; }
  return d;
}

// ── wachttijd en verzekering (besluiten Youri 2026-12-11) ──

/** Een niet ontvangen brievenbuspakje kan nog opduiken, soms pas na 10 werkdagen. Daarna maakt de winkel het bedrag over. */
export const REFUND_WAIT_WORKDAYS = 10;
/** Zendingen met een inhoud vanaf dit bedrag zijn verzekerd bij XCover; de claim gaat rechtstreeks bij XCover, niet via Sendcloud. */
export const INSURED_FROM_EUR = 30;

const ymd = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Amsterdam", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
function easter(y: number): Date {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(y, month - 1, day, 12));
}
/** Nederlandse feestdagen waarop PostNL niet bezorgt (Koningsdag op zondag schuift naar zaterdag, dat is geen werkdag). */
export function dutchHolidays(y: number): Set<string> {
  const e = easter(y), shift = (n: number) => ymd(addDays(e, n));
  return new Set([`${y}-01-01`, `${y}-04-27`, `${y}-12-25`, `${y}-12-26`, shift(1), shift(39), shift(50), ...(y % 5 === 0 ? [`${y}-05-05`] : [])]);
}
export const isWorkday = (d: Date) => !["Sat", "Sun"].includes(weekday(d)) && !dutchHolidays(Number(ymd(d).slice(0, 4))).has(ymd(d));
/** n werkdagen verder (maandag tot en met vrijdag, zonder Nederlandse feestdagen). */
export function addWorkdays(from: Date, n: number): Date {
  let d = from;
  for (let left = n; left > 0;) { d = addDays(d, 1); if (isWorkday(d)) left--; }
  return d;
}
/** Vanaf deze dag vergoedt de winkel een niet ontvangen brievenbuspakje dat niet meer is opgedoken. Null bij andere meldingen. */
export const refundAfter = (x: { kind: ClaimKind; type: ParcelType; createdAt: Date }) =>
  mayStillArrive(x.kind) && x.type === "MAILBOX" ? addWorkdays(x.createdAt, REFUND_WAIT_WORKDAYS) : null;
/** XCover: bij "bezorgd maar niet ontvangen" moet de claim binnen 10 dagen na de bezorgscan binnen zijn, anders wijst XCover hem af (gezien bij een afgewezen claim, 2026-11). */
export const XCOVER_DELIVERED_CLAIM_DAYS = 10;
export const xcoverClaimBefore = (x: { kind: ClaimKind; deliveredAt: Date | null }) =>
  x.kind === "NOT_RECEIVED" && x.deliveredAt ? new Date(x.deliveredAt.getTime() + XCOVER_DELIVERED_CLAIM_DAYS * 864e5) : null;
export const isInsured = (value: number | null | undefined) => value != null && value >= INSURED_FROM_EUR;
/** Waarde van de inhoud in euro (stukprijs na kortingen x aantal), afgerond op centen. Null als een prijs onbekend is. */
export function contentValueOf(items: { qty: number; price?: number | null }[]): number | null {
  if (!items.length || items.some((i) => i.price == null)) return null;
  return Math.round(items.reduce((n, i) => n + i.qty * (i.price as number), 0) * 100) / 100;
}

/** Stand van de verzekeringsclaim bij XCover (rechtstreeks ingediend, niet via Sendcloud). */
export const INSURANCE_STATUSES = ["FILED", "APPROVED", "PAID", "REJECTED", "WITHDRAWN"] as const;
export type InsuranceStatus = (typeof INSURANCE_STATUSES)[number];

export interface ClaimDeadlines { investigationFrom: Date | null; reportBefore: Date | null; noInvestigation: boolean }

export function claimDeadlines(x: { kind: ClaimKind; type: ParcelType; shippedAt?: Date | null; deliveredAt?: Date | null }): ClaimDeadlines {
  const none = { investigationFrom: null, reportBefore: null, noInvestigation: false };
  if (x.kind === "WRONG_ITEM") return none;
  if (x.type === "MAILBOX") return { ...none, noInvestigation: true };
  if (mayStillArrive(x.kind)) {
    // niet bezorgd: een dag onderweg plus de twee bezorgdagen van PostNL
    const base = x.deliveredAt ? addDeliveryDays(x.deliveredAt, 2) : x.shippedAt ? addDeliveryDays(x.shippedAt, 3) : null;
    return { ...none, investigationFrom: base };
  }
  return { ...none, reportBefore: x.deliveredAt ? addDeliveryDays(x.deliveredAt, 7) : null };
}

// ── tokens en kenmerk ──

function secret() {
  const s = process.env.AUTH_SECRET;
  if (!s) throw new Error("AUTH_SECRET ontbreekt (nodig voor pakketmeldingen)");
  return s;
}
const sign = (purpose: string, body: string) => createHmac("sha256", secret()).update(`parcel-claim:${purpose}:${body}`).digest();

/** `order` = de klant heeft ordernummer en e-mail bewezen (kort geldig); `received` = knop "Toch ontvangen" in de mail. */
export type TokenPurpose = "order" | "received";

export function createClaimToken(purpose: TokenPurpose, data: Record<string, string>, ttlMs: number, now = Date.now()): string {
  const body = Buffer.from(JSON.stringify({ ...data, exp: now + ttlMs })).toString("base64url");
  return `${body}.${sign(purpose, body).toString("base64url")}`;
}

export function readClaimToken(purpose: TokenPurpose, token: string, now = Date.now()): Record<string, string> | null {
  const [body, sig, rest] = (token || "").split(".");
  if (!body || !sig || rest !== undefined) return null;
  const expected = sign(purpose, body), given = Buffer.from(sig, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const { exp, ...data } = JSON.parse(Buffer.from(body, "base64url").toString()) as Record<string, string> & { exp: unknown };
    return typeof exp === "number" && exp > now ? (data as Record<string, string>) : null;
  } catch { return null; }
}

const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
/** Kenmerk zonder letters en cijfers die op elkaar lijken, bv. PM-7K3QXD. */
export const newReference = () => `PM-${Array.from({ length: 6 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("")}`;

/** "#CC512345", "cc 512345" en "512345" zijn hetzelfde ordernummer. */
export function normalizeOrderName(raw: string): string | null {
  const m = /^#?\s*(?:CC)?\s*(\d{4,8})$/i.exec((raw || "").trim());
  return m ? `#CC${m[1]}` : null;
}

// ── invoer ──

 
const clean = (s: string) => s.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").trim();
const text = (max: number, min = 0) => z.string().max(max * 2).transform(clean).pipe(z.string().min(min).max(max));

export const lookupSchema = z.object({
  v: z.literal(1),
  order: z.string().max(30),
  email: z.string().trim().toLowerCase().max(200).pipe(z.email()),
  locale: z.string().max(10).optional(),
  website: z.string().max(200).optional(),
});

export const claimSchema = z.object({
  v: z.literal(1),
  token: z.string().max(1000),
  kind: z.enum(CLAIM_KINDS),
  locale: z.string().max(10).optional(),
  root: z.string().max(20).optional(),
  website: z.string().max(200).optional(),
  elapsed: z.number().optional(),
  fullName: text(100, 3),
  street: text(100, 2),
  houseNumber: text(12, 1).pipe(z.string().regex(/\d/)),
  addition: text(12).optional(),
  postalCode: text(12, 3),
  city: text(80, 2),
  country: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/),
  phone: text(30).optional(),
  explanation: text(1000).optional(),
  receivedInstead: text(300).optional(),
  checks: z.array(z.enum(CHECK_KEYS)).max(CHECK_KEYS.length).default([]),
  items: z.array(z.object({ id: z.string().regex(/^\d+$/), qty: z.number().int().min(1).max(999) })).max(100).default([]),
  wasOpened: z.enum(["yes", "no", "unknown"]).optional(),
  hasPackaging: z.boolean().default(true),
  statements: z.array(z.enum(STATEMENT_KEYS)).max(STATEMENT_KEYS.length).default([]),
  statementVersion: z.string().max(20).optional(),
  truthful: z.boolean().default(false),
  place: text(80).optional(),
  signature: z.array(z.array(z.tuple([z.number().min(0).max(SIGNATURE_WIDTH), z.number().min(0).max(SIGNATURE_MAX_HEIGHT)])).max(3000)).max(80).default([]),
}).superRefine((d, ctx) => {
  const bad = (path: string, message = "required") => ctx.addIssue({ code: "custom", path: [path], message });
  if (d.kind === "NOT_RECEIVED" && CHECK_KEYS.some((k) => !d.checks.includes(k))) bad("checks");
  if (["DAMAGED", "MISSING", "WRONG_ITEM"].includes(d.kind) && !d.items.length) bad("items");
  if (d.kind === "MISSING" && !d.wasOpened) bad("wasOpened");
  if (d.kind === "WRONG_ITEM" && !d.receivedInstead) bad("receivedInstead");
  if (d.kind === "DAMAGED" && !d.explanation) bad("explanation");
  if (!needsStatement(d.kind)) return;
  const need = REQUIRED_STATEMENT[d.kind];
  if (need && !d.statements.includes(need)) bad("statements");
  if (statementConflict(d.statements)) bad("statements", "conflict");
  if (!d.truthful) bad("truthful");
  if (!d.place) bad("place");
  if (d.signature.flat().length > 8000) bad("signature", "large");
  const s = signatureProblem(d.signature as Strokes);
  if (s) bad("signature", s);
});
export type ClaimInput = z.infer<typeof claimSchema>;

/** De klant tekent de tekst die op het scherm stond; is die intussen gewijzigd, dan eerst de nieuwe laten zien. */
export const statementOutdated = (d: Pick<ClaimInput, "kind" | "statementVersion">) => needsStatement(d.kind) && d.statementVersion !== STATEMENT_VERSION;
