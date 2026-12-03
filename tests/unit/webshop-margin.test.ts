import { describe, expect, it } from "vitest";
import { cardmarketPeriods, isMarginLine, payoutLines, quarterSummary, quarterSummaryFrom, VAT_FRACTION } from "@/lib/webshop/margin-config";

const payout = (date: string, marge: number, extra: Partial<Record<string, number>> = {}) => ({
  date, amount: 0, marge, normaal: 0, ship: 0, refundMarge: 0, refundNormaal: 0, refundShip: 0, fees: 0, adjust: 0, other: 0, ...extra,
});

describe("isMarginLine", () => {
  it("tag marge wint", () => expect(isMarginLine({ productType: "Booster Box", tags: ["Marge"] })).toBe(true));
  it("kaarttype is marge", () => expect(isMarginLine({ productType: "Reverse Holo" })).toBe(true));
  it("sealed is geen marge", () => expect(isMarginLine({ productType: "Elite Trainer Box", tags: [] })).toBe(false));
  it("kaarttitel zonder type (verwijderd product) is marge", () =>
    expect(isMarginLine({ productType: null, title: "Base Set - 017/102 - Beedrill" })).toBe(true));
  it("sealed zonder type is geen marge", () => expect(isMarginLine({ productType: "", title: "Celebrations Booster Pack" })).toBe(false));
});

describe("cardmarketPeriods", () => {
  it("inkoop tussen twee saldo's = stortingen - (nieuw - oud saldo), naar dagen over maanden verdeeld", () => {
    const r = cardmarketPeriods([
      { date: "2026-11-01", kind: "BALANCE", amount: 20 },
      { date: "2026-11-01", kind: "DEPOSIT", amount: 500 }, // zelfde dag als het saldo: telt bij de nieuwe periode
      { date: "2026-11-20", kind: "DEPOSIT", amount: 400 },
      { date: "2026-12-01", kind: "BALANCE", amount: 120 },
      { date: "2026-12-03", kind: "DEPOSIT", amount: 250 },
    ]);
    expect(r.periods).toEqual([{ from: "2026-11-01", to: "2026-12-01", startBalance: 20, endBalance: 120, deposits: 900, purchases: 800 }]);
    expect(r.byMonth).toEqual([{ month: "2026-11", purchases: 800 }]);
    expect(r.open).toEqual({ since: "2026-12-01", balance: 120, deposits: 250, count: 1 });
  });
  it("verdeelt een periode over twee maanden naar verhouding van de dagen", () => {
    const r = cardmarketPeriods([
      { date: "2026-03-22", kind: "BALANCE", amount: 0 },
      { date: "2026-03-22", kind: "DEPOSIT", amount: 200 },
      { date: "2026-04-11", kind: "BALANCE", amount: 0 },
    ]);
    expect(r.byMonth).toEqual([{ month: "2026-03", purchases: 100 }, { month: "2026-04", purchases: 100 }]);
  });
});

describe("quarterSummary", () => {
  it("rekent btw over de marge en schuift een negatieve marge door", () => {
    const q = quarterSummary(
      2026,
      [payout("2026-01-10", 1000), payout("2026-04-10", 3000, { refundMarge: -100 }), payout("2025-12-30", 999)],
      [{ month: "2026-03", purchases: 1500 }],
      [{ date: "2026-05-01", amount: 400 }],
    );
    expect(q[0]).toMatchObject({ marginRevenue: 1000, purchases: 1500, margin: 0, vat: 0, carriedOut: -500 });
    expect(q[1]).toMatchObject({ marginRevenue: 2900, purchases: 400, carriedIn: -500, margin: 2000 });
    expect(q[1].vat).toBeCloseTo(2000 * VAT_FRACTION, 2);
    expect(q[1].vatWithoutScheme).toBeCloseTo(2900 * VAT_FRACTION, 2);
  });
});

describe("quarterSummaryFrom", () => {
  it("schuift een negatieve marge door over de jaargrens", () => {
    const q = quarterSummaryFrom(2027, [payout("2026-11-01", 1000), payout("2027-01-15", 2000)], [{ month: "2026-12", purchases: 1600 }], []);
    expect(q[0]).toMatchObject({ carriedIn: -600, marginRevenue: 2000, margin: 1400 });
  });
});

describe("payoutLines", () => {
  it("laat lege onderdelen weg en telt op tot het bankbedrag", () => {
    const p = payout("2026-11-30", 6046.86, { amount: 7312.96, normaal: 798.97, ship: 582.05, refundMarge: -7.99, refundNormaal: -0.68, refundShip: -0.82, fees: -105.43 });
    const lines = payoutLines(p);
    expect(lines.map((l) => l.key)).not.toContain("adjust");
    expect(lines.reduce((a, l) => a + l.amount, 0)).toBeCloseTo(7312.96, 2);
  });
});
