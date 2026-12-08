import { beforeAll, describe, expect, it, vi } from "vitest";
import { PDFDocument } from "pdf-lib";
import {
  CHECK_KEYS, addDeliveryDays, carrierFrom, claimDeadlines, claimSchema, compareAddress, createClaimToken, newReference, normalizeOrderName, parcelTypeFrom,
  printedStatements, productCodeFromUrl, readClaimToken, requiredPhotos, signatureProblem, sniffImage, splitStreet, statementConflict, statementOutdated, statementsFor,
  summarizeEvents, type ClaimAddress, type Strokes,
} from "@/lib/webshop/parcel-claim-core";
import { CLAIM_TEXT, STATEMENT_VERSION } from "@/lib/webshop/parcel-claim-text";
import { renderClaimPdf, type ClaimPdfData } from "@/lib/webshop/parcel-claim-pdf";
import { SIGNATURE } from "../fixtures/parcel-signature";

vi.mock("server-only", () => ({}));
beforeAll(() => { process.env.AUTH_SECRET ??= "test-secret-pakketmeldingen"; });

const line = (n: number, f: (t: number) => [number, number]) => Array.from({ length: n }, (_, i) => f(i / (n - 1)));

describe("pakkettype en vervoerder", () => {
  const url = (code: string) => `https://tracking.eu-central-1-0.sendcloud.sc/forward?carrier=postnl&code=3SABCD0000000&shipping_product_code=postnl%3A${code}`;
  it("leest het type uit de Sendcloud-link, niet uit de naam van de verzendmethode", () => {
    const type = (code: string, shippingTitle = "Standaard Pakket PostNL") => parcelTypeFrom({ productCode: productCodeFromUrl(url(code)), shippingTitle });
    expect(type("brievenbus")).toBe("MAILBOX");
    expect(type("standard")).toBe("PARCEL");
    expect(type("pakketnlbe")).toBe("PARCEL");
    expect(type("pakjegemak")).toBe("PICKUP");
    expect(type("standard", "Aangetekend Pakket PostNL")).toBe("REGISTERED");
  });
  it("weet bij 'small' pas het type als Sendcloud het zegt", () => {
    expect(parcelTypeFrom({ productCode: "postnl:small" })).toBe("UNKNOWN");
    expect(parcelTypeFrom({ productCode: "postnl:small", isMailBox: true })).toBe("MAILBOX");
    expect(parcelTypeFrom({ productCode: "postnl:small", isMailBox: false })).toBe("PARCEL");
    expect(parcelTypeFrom({ shippingTitle: "Standaard Pakket PostNL" })).toBe("UNKNOWN");
  });
  it("vervoerder, ook als Shopify 'Andere' zegt", () => {
    expect(productCodeFromUrl("geen link")).toBeNull();
    expect(carrierFrom("PostNL")).toBe("POSTNL");
    expect(carrierFrom("Andere", null, "3SABCD0000000")).toBe("POSTNL");
    expect(carrierFrom("DPD", null, "01234567890123")).toBe("DPD");
    expect(carrierFrom(null)).toBe("OTHER");
  });
});

describe("tracking samenvatten", () => {
  const ev = (event_at: string, phase: string, more = {}) => ({ event_at, phase, exception: "none", event_type: "carrier", ...more });
  it("bezorgd in de brievenbus, bij de buren of via een afhaalpunt", () => {
    const base = [ev("2026-12-07T10:00:00Z", "sorted"), ev("2026-12-06T10:00:00Z", "announced")];
    const s = summarizeEvents([ev("2026-12-08T12:00:00Z", "delivered", { sub_status: "mailbox" }), ...base]);
    expect(s).toMatchObject({ state: "DELIVERED", deliveredTo: "mailbox", deliveredAt: "2026-12-08T12:00:00Z" });
    expect(s.steps.map((x) => x.state)).toEqual(["DELIVERED", "IN_TRANSIT", "ANNOUNCED"]);
    expect(summarizeEvents([ev("2026-12-08T12:00:00Z", "delivered", { sub_status: "neighbour" })]).deliveredTo).toBe("neighbour");
    expect(summarizeEvents([ev("2026-12-09T12:00:00Z", "delivered"), ev("2026-12-08T12:00:00Z", "pup")]).deliveredTo).toBe("point");
  });
  it("slaat losse meldingen en claims over en kijkt naar de tijd, niet naar de volgorde", () => {
    const s = summarizeEvents([
      ev("2026-12-06T10:00:00Z", "in_transit"),
      { event_at: "2026-12-09T10:00:00Z", event_type: "claim", phase: "open" },
      { event_at: "2026-12-08T10:00:00Z", event_type: "carrier", phase: "none", exception: "none" },
      { event_at: "2026-12-07T10:00:00Z", event_type: "carrier", phase: "none", exception: "returned_sender" },
    ]);
    expect(s.state).toBe("RETURNING");
    expect(s.deliveredAt).toBeNull();
    expect(summarizeEvents([]).state).toBe("UNKNOWN");
  });
});

describe("adresvergelijking", () => {
  const given: ClaimAddress = { fullName: "Jan de Vries", street: "Dorpsstraat", houseNumber: "12", addition: "A", postalCode: "1234 AB", city: "Hulst", country: "NL" };
  const order = { name: "J. de Vries", address1: "Dorpsstraat 12a", address2: null, zip: "1234ab", city: "HULST", countryCode: "NL" };
  it("splitst de adresregels van Shopify", () => {
    expect(splitStreet("Dorpsstraat 12a")).toEqual({ street: "Dorpsstraat", houseNumber: "12", addition: "a" });
    expect(splitStreet("Dorpsstraat 12", "A")).toEqual({ street: "Dorpsstraat", houseNumber: "12", addition: "A" });
    expect(splitStreet("Dorpsstraat", "12-3")).toEqual({ street: "Dorpsstraat", houseNumber: "12", addition: "3" });
    expect(splitStreet("Kerkstraat 5 bus 3")).toEqual({ street: "Kerkstraat", houseNumber: "5", addition: "bus 3" });
    expect(splitStreet("Plein 1944 7")).toEqual({ street: "Plein 1944", houseNumber: "7", addition: "" });
    expect(splitStreet("Laan van Meerdervoort 100-2")).toMatchObject({ street: "Laan van Meerdervoort", houseNumber: "100", addition: "2" });
  });
  it("gelijk, ook met andere schrijfwijze", () => {
    expect(compareAddress(given, order).verdict).toBe("MATCH");
    expect(compareAddress({ ...given, houseNumber: "12A", addition: "" }, order).verdict).toBe("MATCH");
    expect(compareAddress({ ...given, street: "Dorpsstr." }, order).verdict).toBe("MATCH");
    expect(compareAddress({ ...given, street: "Kerkstraat", houseNumber: "5", addition: "3", postalCode: "9000", city: "Gent", country: "BE" },
      { name: "De Vries", address1: "Kerkstraat 5 bus 3", zip: "9000", city: "Gent", countryCode: "BE" }).verdict).toBe("MATCH");
  });
  it("noemt precies wat er anders is", () => {
    const r = compareAddress({ ...given, houseNumber: "21" }, order);
    expect(r.verdict).toBe("DIFFERENT");
    expect(r.fields).toEqual([{ field: "houseNumber", given: "21", order: "12" }]);
    expect(compareAddress({ ...given, addition: "" }, order).fields.map((f) => f.field)).toEqual(["addition"]);
    expect(compareAddress({ ...given, postalCode: "1234 AC" }, order).verdict).toBe("DIFFERENT");
    expect(compareAddress({ ...given, fullName: "Piet Jansen" }, order)).toMatchObject({ verdict: "MINOR", fields: [{ field: "name" }] });
  });
  it("ziet dat het wel het factuuradres is, en een order zonder adres", () => {
    expect(compareAddress(given, { ...order, address1: "Elders 1", zip: "9999 ZZ" }, order)).toMatchObject({ verdict: "DIFFERENT", billingMatches: true });
    expect(compareAddress(given, null).verdict).toBe("NO_ADDRESS");
    // een omschrijving achter het nummer of op regel 2: weglaten is een klein verschil, een ander nummer niet
    expect(splitStreet("Kerkstraat 9 Achterhuis")).toEqual({ street: "Kerkstraat", houseNumber: "9", addition: "Achterhuis" });
    const back = { ...order, address1: "Kerkstraat 9 Achterhuis", address2: null }, at = { ...given, street: "Kerkstraat", houseNumber: "9", addition: "" };
    expect(compareAddress({ ...at, addition: "achterhuis" }, back).verdict).toBe("MATCH");
    expect(compareAddress(at, back).verdict).toBe("MINOR");
    expect(compareAddress({ ...at, houseNumber: "8" }, back).verdict).toBe("DIFFERENT");
    expect(compareAddress({ ...given, addition: "" }, order).verdict).toBe("DIFFERENT");
  });
});

describe("handtekening", () => {
  it("keurt een punt, streep, vinkje, kruis en rondje af", () => {
    expect(signatureProblem([])).toBe("empty");
    expect(signatureProblem([[[500, 150]]])).toBe("empty");
    expect(signatureProblem([line(40, (t) => [100 + 800 * t, 150])])).toBe("small");
    expect(signatureProblem([line(60, (t) => [100 + 800 * t, 100 + 80 * t + Math.sin(t * 90) * 3])])).toBe("simple"); // bibberige streep
    expect(signatureProblem([[...line(15, (t) => [100 + 100 * t, 150 + 120 * t] as [number, number]), ...line(30, (t) => [200 + 300 * t, 270 - 250 * t] as [number, number])]])).toBe("simple");
    expect(signatureProblem([line(30, (t) => [100 + 400 * t, 50 + 250 * t]), line(30, (t) => [500 - 400 * t, 50 + 250 * t])])).toBe("simple");
    expect(signatureProblem([line(60, (t) => [400 + 120 * Math.cos(t * 2 * Math.PI), 150 + 120 * Math.sin(t * 2 * Math.PI)])])).toBe("simple");
    expect(signatureProblem(SIGNATURE.map((s) => s.map(([x, y]) => [x / 10, y / 10])) as Strokes)).toBe("small");
  });
  it("keurt een geschreven handtekening goed", () => expect(signatureProblem(SIGNATURE)).toBeNull());
});

describe("termijnen voor de winkel", () => {
  const fri = new Date("2026-12-04T12:00:00Z");
  it("zondag telt niet mee", () => expect(addDeliveryDays(fri, 2).toISOString().slice(0, 10)).toBe("2026-12-07"));
  it("geen onderzoek voor een brievenbuspakje", () => {
    expect(claimDeadlines({ kind: "NOT_RECEIVED", type: "MAILBOX", deliveredAt: fri })).toEqual({ investigationFrom: null, reportBefore: null, noInvestigation: true });
  });
  it("onderzoek na 2 bezorgdagen, schade binnen 7 dagen", () => {
    expect(claimDeadlines({ kind: "NOT_RECEIVED", type: "PARCEL", deliveredAt: fri }).investigationFrom?.toISOString().slice(0, 10)).toBe("2026-12-07");
    expect(claimDeadlines({ kind: "LOST", type: "PARCEL", shippedAt: fri }).investigationFrom?.toISOString().slice(0, 10)).toBe("2026-12-08");
    expect(claimDeadlines({ kind: "DAMAGED", type: "PARCEL", deliveredAt: fri }).reportBefore?.toISOString().slice(0, 10)).toBe("2026-12-12");
    expect(claimDeadlines({ kind: "WRONG_ITEM", type: "MAILBOX" }).noInvestigation).toBe(false);
  });
});

describe("tokens, ordernummer en foto's", () => {
  it("token alleen geldig voor zijn doel, tot de vervaltijd en ongewijzigd", () => {
    const now = 1_000_000, t = createClaimToken("order", { o: "1", f: "2" }, 60_000, now);
    expect(readClaimToken("order", t, now + 59_000)).toEqual({ o: "1", f: "2" });
    expect(readClaimToken("order", t, now + 60_000)).toBeNull();
    expect(readClaimToken("received", t, now)).toBeNull();
    const [, sig] = t.split(".");
    expect(readClaimToken("order", `${Buffer.from(JSON.stringify({ o: "9", exp: now * 9 })).toString("base64url")}.${sig}`, now)).toBeNull();
    for (const bad of ["", "a", "a.b", `${t}.x`]) expect(readClaimToken("order", bad, now)).toBeNull();
  });
  it("ordernummer in alle vormen, zonder zoekopdrachten door te laten", () => {
    for (const s of ["#CC512345", "cc512345", " 512345 ", "#512345"]) expect(normalizeOrderName(s)).toBe("#CC512345");
    for (const s of ["", "abc", "512345 OR name:*", "*"]) expect(normalizeOrderName(s)).toBeNull();
    expect(newReference()).toMatch(/^PM-[2-9A-HJ-NP-Z]{6}$/);
  });
  it("verplichte foto's en echt bestandstype", () => {
    expect(requiredPhotos("DAMAGED", true)).toEqual(["OUTSIDE", "LABEL", "INSIDE", "DAMAGE"]);
    expect(requiredPhotos("DAMAGED", false)).toEqual(["DAMAGE"]);
    expect(requiredPhotos("NOT_RECEIVED", true)).toEqual([]);
    expect(requiredPhotos("MISSING", true)).toEqual([]);
    expect(sniffImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(sniffImage(new TextEncoder().encode("<svg onload=alert(1)>"))).toBeNull();
  });
});

describe("invoer", () => {
  const ok = {
    v: 1, token: "x", kind: "NOT_RECEIVED", fullName: "Jan de Vries", street: "Dorpsstraat", houseNumber: "12", postalCode: "1234 AB", city: "Hulst", country: "nl",
    checks: [...CHECK_KEYS], statements: ["notReceived"], statementVersion: STATEMENT_VERSION, truthful: true, place: "Hulst", signature: SIGNATURE,
  };
  const fields = (over: object) => { const r = claimSchema.safeParse({ ...ok, ...over }); return r.success ? [] : [...new Set(r.error.issues.map((i) => String(i.path[0])))]; };
  it("goed ingevuld", () => expect(fields({})).toEqual([]));
  it("mist iets of spreekt zichzelf tegen", () => {
    expect(fields({ checks: ["mailbox"] })).toEqual(["checks"]);
    expect(fields({ statements: ["notSigned"] })).toEqual(["statements"]);
    expect(fields({ statements: ["notReceived", "damaged"] })).toEqual(["statements"]);
    expect(fields({ signature: [line(40, (t) => [100 + 800 * t, 150])] })).toEqual(["signature"]);
    expect(fields({ truthful: false, place: " " })).toEqual(["truthful", "place"]);
    expect(fields({ kind: "DAMAGED", statements: ["damaged"] })).toEqual(["items", "explanation"]);
    expect(fields({ kind: "MISSING", statements: ["missing"], items: [{ id: "1", qty: 1 }] })).toEqual(["wasOpened"]);
    expect(statementConflict(["signed", "unknownHandwriting"])).not.toBeNull();
  });
  it("verkeerd artikel: zonder verklaring en handtekening", () => {
    expect(fields({ kind: "WRONG_ITEM", statements: [], signature: [], truthful: false, place: undefined, items: [{ id: "1", qty: 1 }], receivedInstead: "Pikachu" })).toEqual([]);
    expect(statementOutdated({ kind: "WRONG_ITEM" })).toBe(false);
    expect(statementOutdated({ kind: "LOST", statementVersion: "oud" })).toBe(true);
  });
  it("de getoonde regels spreken elkaar nooit verplicht tegen en bestaan in drie talen", () => {
    for (const type of ["MAILBOX", "UNKNOWN"] as const) {
      expect(statementsFor("NOT_RECEIVED", type)).toEqual(["notReceived"]);
      expect(statementsFor("LOST", type)).toEqual(["notReceived"]);
      expect(statementsFor("DAMAGED", type)).toEqual(["damaged", "missing"]);
      expect(printedStatements(type)).toEqual(["damaged", "notReceived", "missing"]);
    }
    expect(printedStatements("PARCEL")).toHaveLength(6);
    expect(statementsFor("NOT_RECEIVED", "REGISTERED")).toContain("unknownHandwriting");
    const keys = (o: object): string[] => Object.entries(o).flatMap(([k, v]) => (typeof v === "object" ? keys(v).map((x) => `${k}.${x}`) : [k]));
    for (const l of ["en", "de"] as const) expect(keys(CLAIM_TEXT[l])).toEqual(keys(CLAIM_TEXT.nl));
  });
});

describe("PDF", () => {
  const base: ClaimPdfData = {
    reference: "PM-7K3QXD", locale: "nl", kind: "NOT_RECEIVED", orderName: "#CC512345", orderedAt: new Date("2026-12-04T09:00:00Z"), trackingNumber: "3SABCD0000000", carrierName: "PostNL",
    isPostnl: true, parcelType: "MAILBOX", fullName: "Jan de Vries", street: "Dorpsstraat", houseNumber: "12", postalCode: "1234 AB", city: "Hulst", country: "NL", email: "jan@example.com",
    statements: ["notReceived"], checks: [...CHECK_KEYS], items: [], hasPackaging: true, place: "Hulst", signedAt: new Date("2026-12-09T14:32:00Z"), signature: SIGNATURE, photos: [],
  };
  const pages = async (d: Partial<ClaimPdfData>) => (await PDFDocument.load(await renderClaimPdf({ ...base, ...d }))).getPageCount();
  it("past op één pagina, ook met vertaling", async () => {
    expect(await pages({})).toBe(1);
    for (const locale of ["en", "de"] as const) expect(await pages({ locale, shippedAt: new Date("2026-12-05T09:00:00Z"), phone: "0612345678", parcelType: "REGISTERED", statements: ["notReceived", "notSigned"], explanation: "Ich war zu Hause." })).toBe(1);
  });
  it("valt niet om over bijzondere tekens, emoji en lange tekst", async () => {
    expect(await pages({ fullName: "Şükrü Wałęsa-Øvergård 🎴 李", explanation: "x".repeat(900) })).toBeGreaterThan(0);
  });
});
