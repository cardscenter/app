import { describe, expect, it, vi } from "vitest";
import { addWorkdays, contentValueOf, dutchHolidays, isInsured, isWorkday, refundAfter, xcoverClaimBefore } from "@/lib/webshop/parcel-claim-core";
import { deadlineText, insuranceText } from "@/lib/webshop/parcel-claim-email";
import { claimNarrative } from "@/lib/webshop/parcel-claim-dossier";
import { claimView } from "@/lib/webshop/parcel-claim";

vi.mock("server-only", () => ({}));

const at = (s: string) => new Date(`${s}T10:00:00+01:00`);
const ymd = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Amsterdam" }).format(d);

describe("werkdagen en feestdagen", () => {
  it("kent de Nederlandse feestdagen, met Pasen berekend en 5 mei alleen in lustrumjaren", () => {
    const h26 = dutchHolidays(2026);
    for (const d of ["2026-01-01", "2026-04-06", "2026-04-27", "2026-05-14", "2026-05-25", "2026-12-25", "2026-12-26"]) expect(h26.has(d), d).toBe(true);
    expect(h26.has("2026-05-05")).toBe(false);
    expect(dutchHolidays(2025).has("2025-05-05")).toBe(true);
  });
  it("telt weekend en feestdagen niet mee", () => {
    expect(isWorkday(at("2026-12-12"))).toBe(false);
    expect(isWorkday(at("2026-12-25"))).toBe(false);
    expect(isWorkday(at("2026-12-28"))).toBe(true);
    expect(ymd(addWorkdays(at("2026-12-10"), 10))).toBe("2026-12-24");
    expect(ymd(addWorkdays(at("2026-12-17"), 10))).toBe("2027-01-04");
  });
});

describe("wachttijd en verzekering", () => {
  it("geeft alleen een vergoedingsdatum bij een niet ontvangen of zoekgeraakt brievenbuspakje", () => {
    expect(ymd(refundAfter({ kind: "NOT_RECEIVED", type: "MAILBOX", createdAt: at("2026-12-10") })!)).toBe("2026-12-24");
    expect(refundAfter({ kind: "LOST", type: "MAILBOX", createdAt: at("2026-12-10") })).not.toBeNull();
    expect(refundAfter({ kind: "NOT_RECEIVED", type: "PARCEL", createdAt: at("2026-12-10") })).toBeNull();
    expect(refundAfter({ kind: "DAMAGED", type: "MAILBOX", createdAt: at("2026-12-10") })).toBeNull();
  });
  it("rekent de waarde van de inhoud en verzekert vanaf 30 euro", () => {
    expect(contentValueOf([{ qty: 2, price: 9.99 }, { qty: 1, price: 2.49 }])).toBe(22.47);
    expect(contentValueOf([{ qty: 1, price: null }])).toBeNull();
    expect(contentValueOf([])).toBeNull();
    expect(isInsured(29.99)).toBe(false);
    expect(isInsured(30)).toBe(true);
    expect(insuranceText(22.47).insured).toBe(false);
    expect(insuranceText(45).text).toContain("rechtstreeks bij XCover");
    expect(insuranceText(null).insured).toBe(false);
  });
  it("rekent de termijn van XCover: 10 dagen na de bezorgscan, alleen bij bezorgd maar niet ontvangen", () => {
    const scan = new Date("2026-12-05T13:00:00Z");
    expect(xcoverClaimBefore({ kind: "NOT_RECEIVED", deliveredAt: scan })?.toISOString()).toBe("2026-12-15T13:00:00.000Z");
    expect(xcoverClaimBefore({ kind: "NOT_RECEIVED", deliveredAt: null })).toBeNull();
    expect(xcoverClaimBefore({ kind: "DAMAGED", deliveredAt: scan })).toBeNull();
    const track = { state: "DELIVERED", at: scan.toISOString(), deliveredTo: "mailbox", deliveredAt: scan.toISOString(), steps: [] } as never;
    const open = insuranceText(45, { kind: "NOT_RECEIVED", deliveredAt: null, track }, new Date("2026-12-10T10:00:00Z"));
    expect(open.late).toBe(false);
    expect(open.text).toContain("Uiterlijk indienen");
    expect(insuranceText(45, { kind: "NOT_RECEIVED", deliveredAt: null, track }, new Date("2026-12-16T10:00:00Z")).late).toBe(true);
    expect(insuranceText(20, { kind: "NOT_RECEIVED", deliveredAt: null, track }).claimBefore).toBeNull();
  });
  it("noemt in het admin panel de datum tot wanneer we wachten", () => {
    const text = deadlineText({ kind: "NOT_RECEIVED", parcelType: "MAILBOX", shippedAt: at("2026-12-03"), deliveredAt: null, createdAt: at("2026-12-10") });
    expect(text).toContain("24 december");
  });
});

describe("claimtekst voor XCover", () => {
  it("beschrijft de zending in het Nederlands en Engels", () => {
    const c = claimView({
      id: "x", reference: "PM-TESTXC", openKey: null, kind: "NOT_RECEIVED", status: "NEW", locale: "nl", shopBase: "https://cards-center.nl",
      orderId: "1", orderName: "#CC00001", orderedAt: at("2026-12-01"), parcelKey: "1-1", shippedAt: at("2026-12-03"), trackingNumber: "3STEST000000001", trackingUrl: null,
      carrier: "POSTNL", carrierName: "PostNL", parcelType: "MAILBOX", track: JSON.stringify({ state: "DELIVERED", at: "2026-12-05T10:00:00Z", deliveredTo: "MAILBOX", deliveredAt: null, steps: [] }),
      trackCheckedAt: null, deliveredAt: null, email: "test@example.com", fullName: "Test Klant", street: "Teststraat", houseNumber: "1", addition: null, postalCode: "1234 AB",
      city: "Teststad", country: "NL", phone: null, addressCheck: JSON.stringify({ verdict: "MATCH", fields: [], billingMatches: false }), checks: "[]", statements: "[]",
      statementVersion: null, items: JSON.stringify([{ id: "a", title: "Testkaart", qty: 2, price: 24.5 }]), contentValue: 49, wasOpened: null, hasPackaging: true,
      explanation: null, receivedInstead: null, place: null, signedAt: null, internalNote: null, insuranceStatus: null, insuranceRef: null, insuranceFiledAt: null,
      insurancePaid: null, customerMailedAt: null, shopMailedAt: null, receivedAt: null, closedAt: null, purgedAt: null, createdAt: at("2026-12-10"), updatedAt: at("2026-12-10"),
    });
    const t = claimNarrative(c, { value: 49, claimedValue: 49, photoCount: 0 });
    expect(t.nl).toContain("3STEST000000001");
    expect(t.en).toContain("3STEST000000001");
    expect(t.en).toContain("letterbox parcel");
    expect(t.en).toContain("3 December 2026");
  });
});
