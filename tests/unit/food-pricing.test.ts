import { describe, expect, it } from "vitest";
import {
  addCombo,
  addLooseLine,
  basketCount,
  basketSavings,
  basketTotal,
  changeQty,
  comboPrice,
  discountAmount,
  drinksOnly,
  hasFood,
  lineKey,
  normalizeCode,
  pointsToApply,
  removeLine,
  sanitizeBasket,
  setLineRemoved,
  stepsFor,
  nextStepIndex,
  collectorNumbers,
  type BasketLine,
  type PricedItem,
} from "@/lib/food/pricing";
import { DEFAULT_ITEMS, DEFAULT_CATEGORIES, MENU_RETIRED_IDS, MENU_UPDATED_IDS, sauceAllowedFor } from "@/lib/food/menu-data";

const ITEMS: Record<string, PricedItem> = Object.fromEntries(
  DEFAULT_ITEMS.map((i) => [i.id, { id: i.id, price: i.price, category: i.cat, flow: i.flow ?? null, ingredientCount: i.ing?.length ?? 0 }]),
);
const item = (id: string) => ITEMS[id];
let seq = 0;
const nextG = () => `g${++seq}`;

describe("menuvoordeel", () => {
  it("burger + friet + saus + drankje: friet -1,00, eerste saus gratis, drankje -0,50", () => {
    const b = addCombo([], { id: "classic", removed: [], fries: "friet-g", sauces: ["saus-speciaal", "saus-curry"], drink: "fanta" }, nextG);
    expect(b).toHaveLength(5);
    // 8.50 + (4.00-1.00) + 0 (speciaal gratis) + 0.40 + (2.00-0.50) = 13.40
    expect(basketTotal(b, item)).toBe(13.4);
    expect(basketSavings(b, item)).toBe(2.0); // 1.00 + 0.50 (speciaal) + 0.50
    expect(basketCount(b)).toBe(1);
    expect(comboPrice({ id: "classic", fries: "friet-g", sauces: ["saus-speciaal", "saus-curry"], drink: "fanta" }, item)).toBe(13.4);
  });

  it("zonder onderdelen wordt een combo een los item, identieke regels voegen samen", () => {
    let b = addCombo([], { id: "classic", removed: [], fries: null, sauces: [], drink: null }, nextG);
    expect(b[0].g).toBeNull();
    b = addLooseLine(b, "classic");
    expect(b).toHaveLength(1);
    expect(b[0].qty).toBe(2);
    b = addLooseLine(b, "classic", [1]);
    expect(b).toHaveLength(2);
    expect(lineKey(b[1])).not.toBe(lineKey(b[0]));
  });

  it("aantal op een combo geldt voor alle onderdelen; onderdeel weghalen; alleen main over = los", () => {
    let b = addCombo([], { id: "smash", removed: [], fries: "friet-k", sauces: [], drink: "cola" }, nextG);
    b = changeQty(b, 0, 1);
    expect(b.every((l) => l.qty === 2)).toBe(true);
    expect(basketTotal(b, item)).toBe(round(2 * (7.95 + 2.0 + 1.5)));
    b = removeLine(b, 2); // drankje weg
    expect(b).toHaveLength(2);
    b = removeLine(b, 1); // friet weg → main los
    expect(b).toHaveLength(1);
    expect(b[0].g).toBeNull();
    b = changeQty(b, 0, -2);
    expect(b).toHaveLength(0);
  });

  it("ingrediënten van een losse regel aanpassen voegt duplicaten samen", () => {
    let b = addLooseLine([], "classic", [0]);
    b = addLooseLine(b, "classic", []);
    b = setLineRemoved(b, 1, [0]);
    expect(b).toHaveLength(1);
    expect(b[0].qty).toBe(2);
  });
});

describe("regels", () => {
  it("alleen drinken (en sauzen) is geen eten", () => {
    const b = addLooseLine(addLooseLine([], "cola"), "saus-mayo");
    expect(hasFood(b, item)).toBe(false);
    expect(drinksOnly(b, item)).toBe(true);
    expect(drinksOnly(addLooseLine(b, "broodje-frikandel"), item)).toBe(false);
    expect(drinksOnly([], item)).toBe(false);
  });

  it("kortingscodes: procent, vast, nooit meer dan het subtotaal", () => {
    expect(discountAmount(20, { type: "PCT", value: 10 })).toBe(2);
    expect(discountAmount(3, { type: "EUR", value: 5 })).toBe(3);
    expect(discountAmount(0, { type: "EUR", value: 5 })).toBe(0);
    expect(discountAmount(10, null)).toBe(0);
    expect(normalizeCode(" vrien den ")).toBe("VRIENDEN");
  });

  it("combo-stappen: sausstap valt weg bij burger zonder friet; uitverkochte stappen vallen weg", () => {
    const all = { fries: true, sauce: true, drink: true };
    expect(stepsFor("burger", all)).toEqual(["fries", "sauce", "drink"]);
    expect(stepsFor("burger", { ...all, fries: false })).toEqual(["sauce", "drink"]);
    expect(stepsFor("loaded", all)).toEqual(["drink"]);
    expect(stepsFor(null, all)).toEqual([]);
    const steps = stepsFor("burger", all);
    expect(nextStepIndex({ id: "classic", fries: null }, "burger", steps, 0)).toBe(2);
    expect(nextStepIndex({ id: "classic", fries: "friet-k" }, "burger", steps, 0)).toBe(1);
  });

  it("sanitizeBasket: onbekende items weg, groep zonder main wordt los, aantallen begrensd", () => {
    const raw = [
      { id: "classic", qty: 1, removed: [0, 99, -1, 0], g: "g1", role: "main" },
      { id: "friet-k", qty: 50, removed: [], g: "g1", role: "fries" },
      { id: "weg", qty: 1, removed: [], g: null, role: null },
      { id: "fanta", qty: 1, removed: [], g: "g2", role: "drink" },
    ];
    const { basket, dropped } = sanitizeBasket(raw, item);
    expect(dropped).toEqual(["weg"]);
    expect(basket).toHaveLength(3);
    expect(basket[0].removed).toEqual([0]);
    expect(basket[1].qty).toBe(1); // volgt het hoofdgerecht
    expect(basket[2].g).toBeNull();
    expect(basket[2].role).toBeNull();
    expect(basketSavings(basket, item)).toBe(1.0);
  });

  it("collector-nummers", () => {
    const nos = collectorNumbers(DEFAULT_ITEMS.map((i) => ({ id: i.id, category: i.cat })), DEFAULT_CATEGORIES);
    expect(nos.smash).toBe("B·001/003");
    expect(nos.classic).toBe("B·002/003");
    expect(nos.veggie).toBe("B·003/003");
    expect(nos["monster-nitro"]).toBe("D·018/018");
  });
});

describe("menu december 2026", () => {
  it("de kaart: 3 burgers (een vega), 2 loaded, 3 friet, 5 broodjes, nacho's, 2 tosti's en 5 sauzen; geen losse snacks", () => {
    const count = (cat: string) => DEFAULT_ITEMS.filter((i) => i.cat === cat).length;
    expect(count("burgers")).toBe(3);
    expect(DEFAULT_ITEMS.filter((i) => i.cat === "burgers" && i.veg).map((i) => i.id)).toEqual(["veggie"]);
    expect(count("loaded")).toBe(2);
    expect(count("friet")).toBe(3);
    expect(count("broodjes")).toBe(5);
    expect(DEFAULT_ITEMS.find((i) => i.id === "broodje-kaassouffle")?.veg).toBe(true);
    expect(count("nachos")).toBe(1);
    expect(count("tosti")).toBe(2);
    expect(count("snacks")).toBe(0);
    expect(DEFAULT_ITEMS.filter((i) => i.cat === "sauzen").map((i) => i.id).sort()).toEqual(["saus-curry", "saus-ketchup", "saus-mayo", "saus-mosterd", "saus-speciaal"]);
    expect(DEFAULT_CATEGORIES.find((c) => c.key === "snacks")?.enabled).toBe(false);
    // elke categorie bestaat, en wat van de kaart is gaat er niet weer in
    DEFAULT_ITEMS.forEach((i) => expect(DEFAULT_CATEGORIES.some((c) => c.key === i.cat)).toBe(true));
    MENU_RETIRED_IDS.forEach((id) => expect(DEFAULT_ITEMS.some((i) => i.id === id)).toBe(false));
    MENU_UPDATED_IDS.forEach((id) => expect(DEFAULT_ITEMS.some((i) => i.id === id)).toBe(true));
    expect(DEFAULT_ITEMS.find((i) => i.id === "lf-pork")?.tag?.nl).toBe("Zomerspecial");
  });

  it("nacho's: vijf toppings die je uit kunt zetten, allemaal bij de prijs", () => {
    const n = DEFAULT_ITEMS.find((i) => i.id === "nachos")!;
    expect(n.ing?.map((g) => g.nl)).toEqual(["Salsa", "Guacamole", "Gehakt", "Zure room", "Rode ui"]);
    const b = setLineRemoved(addLooseLine([], "nachos"), 0, [2, 4]);
    expect(basketTotal(b, item)).toBe(7.5);
  });

  it("mosterd alleen bij het broodje kroket; de server haalt hem elders weg", () => {
    expect(sauceAllowedFor("saus-mosterd", "broodje-kroket")).toBe(true);
    expect(sauceAllowedFor("saus-mosterd", "broodje-frikandel")).toBe(false);
    expect(sauceAllowedFor("saus-mayo", "broodje-frikandel")).toBe(true);
    const ok = addCombo([], { id: "broodje-kroket", removed: [], fries: null, sauces: ["saus-mosterd"], drink: null }, nextG);
    expect(sanitizeBasket(ok, item).basket).toHaveLength(2);
    const bad = addCombo([], { id: "broodje-frikandel", removed: [], fries: null, sauces: ["saus-mosterd", "saus-mayo"], drink: null }, nextG);
    const res = sanitizeBasket(bad, item);
    expect(res.dropped).toEqual(["saus-mosterd"]);
    expect(res.basket.map((l) => l.id)).toEqual(["broodje-frikandel", "saus-mayo"]);
  });
});

function round(n: number) {
  return Math.round(n * 100) / 100;
}

export type _L = BasketLine;

describe("pointsToApply", () => {
  it("gebruikt het hele saldo als dat kleiner is dan het bedrag", () => {
    expect(pointsToApply(12.5, 340)).toEqual({ points: 340, euro: 3.4 });
  });
  it("dekt hoogstens het bedrag, op de cent", () => {
    expect(pointsToApply(7.95, 5000)).toEqual({ points: 795, euro: 7.95 });
  });
  it("rondt het bedrag af op centen (float-ruis)", () => {
    expect(pointsToApply(0.1 + 0.2, 1000).points).toBe(30);
  });
  it("geeft niets bij een leeg saldo, negatief saldo of bedrag nul", () => {
    expect(pointsToApply(10, 0).points).toBe(0);
    expect(pointsToApply(10, -50).points).toBe(0);
    expect(pointsToApply(0, 500).points).toBe(0);
  });
});
