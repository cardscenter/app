import { beforeAll, describe, expect, it } from "vitest";
import {
  createRestockUnsubscribeToken, groupRestockByEmail, marketPrefix, nextRestockDigestAt,
  restockLocale, titleFromHandle, verifyRestockUnsubscribeToken,
} from "@/lib/webshop/restock-core";

beforeAll(() => {
  process.env.AUTH_SECRET ??= "test-secret-voor-restock";
});

describe("voorraadmeldingen webshop: helpers", () => {
  it("taal en marktprefix", () => {
    expect(restockLocale("en-GB")).toBe("en");
    expect(restockLocale("de")).toBe("de");
    expect(restockLocale("fr")).toBe("nl");
    expect(restockLocale(undefined)).toBe("nl");
    expect(marketPrefix("/")).toBe("");
    expect(marketPrefix("/de-de/")).toBe("/de-de");
    expect(marketPrefix("/en")).toBe("/en");
    expect(marketPrefix("//evil.com/")).toBe("");
    expect(marketPrefix("/pages/x")).toBe("");
  });

  it("volgende 19:30 winkeltijd, ook rond de zomer- en wintertijd", () => {
    // winter (CET = UTC+1): 19:30 = 18:30 UTC
    expect(nextRestockDigestAt(new Date("2026-12-02T10:00:00Z")).toISOString()).toBe("2026-12-02T18:30:00.000Z");
    // na 19:30: morgen
    expect(nextRestockDigestAt(new Date("2026-12-02T18:31:00Z")).toISOString()).toBe("2026-12-03T18:30:00.000Z");
    // zomer (CEST = UTC+2): 19:30 = 17:30 UTC
    expect(nextRestockDigestAt(new Date("2027-07-01T08:00:00Z")).toISOString()).toBe("2027-07-01T17:30:00.000Z");
    // dag van de omschakeling naar zomertijd (28 maart 2027)
    expect(nextRestockDigestAt(new Date("2027-03-28T00:30:00Z")).toISOString()).toBe("2027-03-28T17:30:00.000Z");
    // na middernacht winkeltijd maar nog vóór middernacht UTC
    expect(nextRestockDigestAt(new Date("2026-12-02T23:30:00Z")).toISOString()).toBe("2026-12-03T18:30:00.000Z");
  });

  it("groepeert per e-mailadres, één regel per variant, taal van de nieuwste melding", () => {
    const at = (s: string) => new Date(s);
    const groups = groupRestockByEmail([
      { id: "1", email: "a@x.nl", locale: "nl", shopBase: "https://cards-center.nl", variantId: "10", updatedAt: at("2026-12-01") },
      { id: "2", email: "a@x.nl", locale: "de", shopBase: "https://cards-center.nl/de-de", variantId: "11", updatedAt: at("2026-12-02") },
      { id: "3", email: "a@x.nl", locale: "nl", shopBase: "https://cards-center.nl", variantId: "10", updatedAt: at("2026-11-01") },
      { id: "4", email: "b@x.nl", locale: "en", shopBase: "https://cards-center.eu", variantId: "10", updatedAt: at("2026-12-01") },
    ]);
    expect(groups).toHaveLength(2);
    const a = groups.find((g) => g.email === "a@x.nl")!;
    expect(a.rows.map((r) => r.variantId).sort()).toEqual(["10", "11"]);
    expect(a.locale).toBe("de");
    expect(a.shopBase).toBe("https://cards-center.nl/de-de");
    expect(groups.find((g) => g.email === "b@x.nl")!.locale).toBe("en");
  });

  it("afmeldtoken: geldig, hoofdletterongevoelig, niet te vervalsen", () => {
    const t = createRestockUnsubscribeToken("Klant@Voorbeeld.nl");
    expect(verifyRestockUnsubscribeToken(t)).toBe("klant@voorbeeld.nl");
    const [, sig] = t.split(".");
    const fake = `${Buffer.from("ander@voorbeeld.nl").toString("base64url")}.${sig}`;
    expect(verifyRestockUnsubscribeToken(fake)).toBeNull();
    expect(verifyRestockUnsubscribeToken("onzin")).toBeNull();
    expect(verifyRestockUnsubscribeToken("")).toBeNull();
  });

  it("titel uit handle als terugval", () => {
    expect(titleFromHandle("charizard-ex-svp-056")).toBe("Charizard Ex Svp 056");
  });
});
