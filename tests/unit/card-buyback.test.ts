import { describe, expect, it, vi } from "vitest";
import { getPriceDoubt } from "@/lib/buyback-price-check";
import { getAvailableVariants, getBuybackPrice, getTrustedPrice } from "@/lib/buyback-pricing";
import { CARD_BUYBACK_TERMS, TERMS_TEXT, buybackLocale } from "@/lib/webshop/card-buyback-terms";
import { REPRINT_SETS, printedKey, printedNumber, sameCardName } from "@/lib/pokewallet/reprint-sets";
import { calculateCardBuyback, cardBuybackSchema, cardImage, cardLabel, type CardCatalog } from "@/lib/webshop/card-buyback-config";
import { renderCardBuybackCustomerEmail, renderCardBuybackShopEmail } from "@/lib/webshop/card-buyback-email";

vi.mock("server-only", () => ({}));

const NOW = Date.parse("2026-12-08T06:00:00Z");
const fresh = { priceUpdatedAt: "2026-12-07T03:21:12Z" };

describe("controle op foute marktprijzen", () => {
  it("Golisopod GX: marktprijs ver boven TCGplayer", () => {
    expect(getPriceDoubt({ ...fresh, priceAvg30: 18.57, priceTcgplayerHolofoilMarket: 5.09 }, 11.03, false, NOW)).toBe("deviates");
  });
  it("in Amerika goedkoper maar Europa steunt de prijs: 10% eraf", () => {
    const pikachu = { ...fresh, rarity: "Promo", priceAvg: 33.99, priceReverseAvg: null, priceAvg7: 36.67, priceAvg30: 30.75, priceTcgplayerHolofoilMarket: 14.27 };
    expect(getPriceDoubt(pikachu, 24.24, false, NOW)).toBe("us_lower");
    expect(getTrustedPrice(pikachu, 24.24, false, NOW)).toBe(21.82);
    // boven het maximum geen korting, anders komt hij alsnog onder de 50 euro
    expect(getTrustedPrice({ ...pikachu, priceAvg7: 60, priceAvg30: 60, priceTcgplayerHolofoilMarket: 33 }, 52, false, NOW)).toBe(52);
  });
  it("in Amerika goedkoper en Europa steunt de prijs niet: niet inkopen", () => {
    const entei = { ...fresh, priceAvg7: 91.36, priceAvg30: 33.99, priceTcgplayerHolofoilMarket: 27.8 };
    expect(getPriceDoubt(entei, 49.97, false, NOW)).toBe("deviates");
    expect(getPriceDoubt({ ...entei, priceAvg7: null, priceAvg30: 60 }, 49.97, false, NOW)).toBe("deviates");
    expect(getPriceDoubt({ ...entei, priceAvg30: 60, priceTcgplayerHolofoilMarket: 20 }, 49.97, false, NOW)).toBe("deviates");
  });
  it("ver boven het 30-daags gemiddelde", () => {
    expect(getPriceDoubt({ ...fresh, priceAvg30: 3, priceTcgplayerHolofoilMarket: 16 }, 15, false, NOW)).toBe("deviates");
  });
  it("normale schommeling en centenwerk mogen", () => {
    expect(getPriceDoubt({ ...fresh, priceAvg30: 10, priceTcgplayerHolofoilMarket: 10 }, 12, false, NOW)).toBeNull();
    expect(getPriceDoubt({ ...fresh, priceAvg30: 0.4, priceTcgplayerHolofoilMarket: 0.5 }, 1.2, false, NOW)).toBeNull();
  });
  it("verouderd of nooit bijgewerkt", () => {
    expect(getPriceDoubt({ priceUpdatedAt: "2026-10-09T11:15:03Z", priceAvg30: 10, priceTcgplayerHolofoilMarket: 11 }, 10, false, NOW)).toBe("stale");
    expect(getPriceDoubt({ priceUpdatedAt: null, priceAvg30: 10, priceTcgplayerHolofoilMarket: 11 }, 10, false, NOW)).toBe("stale");
  });
  it("vanaf 5 euro is een tweede bron nodig", () => {
    expect(getPriceDoubt({ ...fresh, priceAvg30: 8 }, 8, false, NOW)).toBe("single_source");
    expect(getPriceDoubt({ ...fresh, priceAvg30: 3 }, 3, false, NOW)).toBeNull();
  });
  it("een met de hand gezette prijs vertrouwen we", () => {
    expect(getPriceDoubt({ priceUpdatedAt: null, priceOverrideAvg: 20, priceAvg30: 2 }, 20, false, NOW)).toBeNull();
  });
  it("een twijfelachtige uitvoering valt weg uit de calculator", () => {
    const card = { rarity: "Ultra Rare", priceAvg: 15, priceAvg7: 15, priceTrend: 15, priceAvg30: 3, priceReverseAvg: null, priceTcgplayerHolofoilMarket: 15 };
    expect(getAvailableVariants(card)).toEqual([]);
    expect(getAvailableVariants({ ...card, priceAvg30: 14 })).toHaveLength(1);
  });
});

describe("inkoopprijs", () => {
  it("80% van de dagprijs, dagprijs = marktprijs x 0,97", () => {
    expect(getBuybackPrice(10)).toBe(7.76);
    expect(getBuybackPrice(6.65)).toBe(5.16);
  });
});

const catalog: CardCatalog = {
  v: "x", rules: { rate: 0.8, min: 30, maxQty: 4 }, terms: { version: "1", label: "1", text: [] }, cdn: "https://cdn/", app: "https://app",
  sets: [["sv09", "Journey Together", "2025-03-28", "159"]],
  cards: [["a", "Blaziken ex", "024", 0, 1010, 0, "sx.webp?v=1"], ["b", "Caterpie", "001", 0, 0, 1, "acard-b-low.jpg"], ["c", "Umbreon", "161", 0, 0, 2, ""]],
};
const valid = {
  v: 1, firstName: "Test", lastName: "Persoon", email: "Test@Example.com", iban: "NL91 ABNA 0417 1643 00", holder: "T Persoon",
  nearMint: true, centering: true, english: true, genuine: true, terms: true, termsVersion: "1", items: [["a", 3]], clientTotal: 30.3,
};

describe("aanvraag losse kaarten", () => {
  it("rekent in centen en weigert wat we niet inkopen", () => {
    expect(calculateCardBuyback(catalog, [["a", 3]])).toMatchObject({ totalCents: 3030, count: 3, refused: [] });
    expect(calculateCardBuyback(catalog, [["a", 1], ["b", 1], ["c", 1], ["z", 1]]).refused).toEqual(["b", "c", "z"]);
  });
  it("label en beeld", () => {
    expect(cardLabel("24", "159")).toBe("024/159");
    expect(cardLabel("SWSH129", "")).toBe("SWSH129");
    expect(cardImage(catalog, "sx.webp?v=1")).toBe("https://cdn/x.webp?v=1&width=160");
    expect(cardImage(catalog, "acard-b-low.jpg")).toBe("https://app/api/uploads/card-b-low.jpg");
  });
  it("schema: maximaal 4 stuks, geen dubbele kaart, alle vragen ja, geldig IBAN", () => {
    const ok = cardBuybackSchema.safeParse(valid);
    expect(ok.success && ok.data.email).toBe("test@example.com");
    for (const bad of [{ items: [["a", 5]] }, { items: [["a", 1], ["a", 1]] }, { centering: false }, { iban: "NL91ABNA0417164301" }, { root: "//evil.com" }, { items: [] }])
      expect(cardBuybackSchema.safeParse({ ...valid, ...bad }).success, JSON.stringify(bad)).toBe(false);
  });
});

describe("herdrukken (Classic Collection)", () => {
  it("gebruikt het gedrukte nummer, ook als drie kaarten nummer 106 hebben", () => {
    expect(printedNumber("30th-c", "001")).toBe("004/102");
    expect(printedNumber("30th", "001")).toBeNull();
    for (const s of Object.values(REPRINT_SETS)) {
      const l = Object.values(s.printed).map(printedKey);
      expect(new Set(l).size).toBe(l.length);
    }
    expect(cardLabel("106/160", "")).toBe("106/160");
  });
  it("naam moet kloppen", () => {
    expect(sameCardName("Gengar (Prime)", "Gengar")).toBe(true);
    expect(sameCardName("Charizard", "Genesect EX")).toBe(false);
  });
});

describe("verkoopvoorwaarden", () => {
  it("noemen dezelfde regels als de berekening en hebben geen gedachtestreepjes", () => {
    const t = JSON.stringify(CARD_BUYBACK_TERMS);
    expect(t).toContain("80% van de marktwaarde");
    expect(t).toContain("maximaal 4 exemplaren");
    expect(t).not.toMatch(/[–—]/);
  });
  it("Engels en Duits hebben dezelfde artikelen en bedragen", () => {
    const shape = (l: [string, string[]][]) => l.map(([, x]) => x.length);
    // getallen per bepaling, los van notatie (10,95 of 10.95)
    const nums = (l: [string, string[]][]) => l.map(([, x]) => x.map((z) => (z.match(/[0-9]+([.,][0-9]+)?/g) ?? []).map((n) => n.replace(",", ".")).sort()));
    for (const lang of ["en", "de"] as const) {
      expect(shape(TERMS_TEXT[lang])).toEqual(shape(TERMS_TEXT.nl));
      expect(nums(TERMS_TEXT[lang])).toEqual(nums(TERMS_TEXT.nl));
      expect(JSON.stringify(TERMS_TEXT[lang])).not.toMatch(/[–—]/);
    }
  });
});

describe("klantmail per taal", () => {
  const mail = (locale: string) => renderCardBuybackCustomerEmail(cardBuybackSchema.parse({ ...valid, locale }), calculateCardBuyback(catalog, [["a", 3]]), "https://cards-center.eu", new Date(NOW));
  it("kiest de taal van de webshop", () => {
    expect(["de", "de-DE", "en", "nl", "fr", undefined].map(buybackLocale)).toEqual(["de", "de", "en", "nl", "nl", "nl"]);
    const nl = mail("nl"), en = mail("en"), de = mail("de");
    expect(nl.text).toContain("uiterlijk zondag 13 december");
    expect(en.text).toContain("by Sunday 13 December");
    expect(en.text).toContain("€30.30");
    expect(en.text).toContain("The Netherlands");
    expect(de.text).toContain("Sonntag, 13. Dezember");
    expect(de.text).toContain("Niederlande");
    for (const m of [nl, en, de]) {
      expect(m.html + m.text + m.subject).not.toMatch(/[–—]|undefined|[{]email[}]/);
      expect(m.text).toContain("NL91 ABNA 0417 1643 00");
    }
    for (const m of [en, de]) expect(m.html.replace("Cards Center, losse kaarten", "")).not.toMatch(/ (je|jouw|kaarten|voorwaarden|het|naar) /);
  });
  it("de winkelmail blijft Nederlands en noemt de taal van de klant", () => {
    const m = renderCardBuybackShopEmail(cardBuybackSchema.parse({ ...valid, locale: "de" }), calculateCardBuyback(catalog, [["a", 3]]), { customerMailed: true, market: "cards-center.eu/de" });
    expect(m.text).toContain("Taal en markt: DE, cards-center.eu/de");
    expect(m.subject).toContain("Losse kaarten");
  });
});
