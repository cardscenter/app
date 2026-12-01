/**
 * Menudata van de bestelapp (Community Hub, Fase 4). Puur bestand, port van
 * `cards-center-bestelapp/index.html` (content-blok). De DB (MenuCategory,
 * MenuItem, DiscountCode) wordt hieruit lazy geseed; daarna is de DB leidend
 * (prijzen, uitverkocht, aan/uit) en dient dit bestand alleen als seed.
 *
 * Prijzen zijn placeholders (zie de spec), dranken zijn vastgesteld.
 *
 * Menu van december 2026 (Youri, MENU_VERSION 3): 3 burgers (smashburger,
 * cheeseburger en vega burger), 2 loaded fries (pulled pork als zomerspecial, Parmezaan met
 * truffelmayo), friet klein/middel/groot, broodjes (frikandel, kroket,
 * kaassoufflé, saucijzenbroodje, kaasbroodje), nacho's met toppings die je uit kunt zetten,
 * 2 tosti's, en de sauzen mayo, ketchup, curry, speciaal en mosterd (alleen bij
 * het broodje kroket). Bestaande databases krijgen dit via de menu-sync in
 * menu-server.ts; wat eraf is gaat op "uit" (niet gewist, oude bestellingen
 * verwijzen ernaar).
 */

/** Menuvoordeel: korting per onderdeel zodra het bij een hoofdgerecht in één combo zit. */
export const DEAL = { fries: 1.0, drink: 0.5 } as const;
export const SAUCE_PRICE = 0.4;
export const SAUCE_ML = 37;
export const SPICE_MAX = 4;
export const TIPS = [0, 0.5, 1, 2] as const;
export const NOTE_MAX = 140;
export const NAME_MAX = 24;
export const TABLE_MIN = 1;
export const TABLE_MAX = 16;
export const WAIT_DEFAULT = 15;
export const WAIT_OPTIONS = [15, 20, 30, 45, 60] as const;
export const VAT_RATE = 0.09;
/** Online bestelling zonder betaling vervalt na zoveel minuten (cron). */
export const UNPAID_ONLINE_MINUTES = 30;
/** Eerste bestelnummer van de dag. */
export const FIRST_ORDER_NUMBER = 101;

export type FlowKey = "burger" | "fries" | "snack" | "loaded";
export type StepKey = "fries" | "sauce" | "drink";
export const FLOWS: Record<FlowKey, StepKey[]> = {
  burger: ["fries", "sauce", "drink"],
  fries: ["sauce"],
  snack: ["sauce"],
  loaded: ["drink"],
};

export type I18nPair = { nl: string; en: string };
const I = (nl: string, en: string): I18nPair => ({ nl, en });

/** De 14 wettelijke allergenen (EU 1169/2011). */
export const ALLERGENS: Record<string, I18nPair> = {
  gluten: I("Gluten", "Gluten"),
  schaaldieren: I("Schaaldieren", "Crustaceans"),
  ei: I("Ei", "Egg"),
  vis: I("Vis", "Fish"),
  pinda: I("Pinda", "Peanut"),
  soja: I("Soja", "Soy"),
  melk: I("Melk", "Milk"),
  noten: I("Noten", "Nuts"),
  selderij: I("Selderij", "Celery"),
  mosterd: I("Mosterd", "Mustard"),
  sesam: I("Sesam", "Sesame"),
  sulfiet: I("Sulfiet", "Sulphites"),
  lupine: I("Lupine", "Lupin"),
  weekdieren: I("Weekdieren", "Molluscs"),
};
const BUN = ["gluten", "ei", "melk", "sesam"];

export const DEFAULT_CATEGORIES: Array<{ key: string; code: string; name: string; nameEn: string; enabled?: boolean }> = [
  { key: "burgers", code: "B", name: "Burgers", nameEn: "Burgers" },
  { key: "friet", code: "F", name: "Friet", nameEn: "Fries" },
  { key: "loaded", code: "L", name: "Loaded fries", nameEn: "Loaded fries" },
  { key: "broodjes", code: "R", name: "Broodjes", nameEn: "Rolls" },
  { key: "nachos", code: "N", name: "Nacho's", nameEn: "Nachos" },
  { key: "tosti", code: "T", name: "Tosti's", nameEn: "Toasties" },
  // losse snacks staan sinds december 2026 niet meer op de kaart (Youri)
  { key: "snacks", code: "S", name: "Snacks & sharing", nameEn: "Snacks & sharing", enabled: false },
  { key: "sauzen", code: "C", name: "Sauzen", nameEn: "Sauces" },
  { key: "drank", code: "D", name: "Drinken", nameEn: "Drinks" },
];

/** Versie van het standaardmenu. Hoger dan de versie in de DB (AppConfig menu.version) = de sync in menu-server.ts draait. */
export const MENU_VERSION = 3;
/** Gerechten die bij de sync van deze versie opnieuw uit DEFAULT_ITEMS komen (naam, tekst, prijs, ingrediënten). */
export const MENU_UPDATED_IDS = [
  "classic", "smash", "veggie", "lf-pork", "lf-truffel", "friet-k", "friet-m", "friet-g",
  // nieuw in deze versie (een oudere seed kan sommige id's al hebben, bv. broodje-frikandel onder snacks)
  "broodje-frikandel", "broodje-kroket", "broodje-kaassouffle", "saucijzenbroodje", "kaasbroodje", "nachos", "tosti-hamkaas", "tosti-caprese", "saus-mosterd",
];
/** Van de kaart gehaald (gaan op uit, worden niet gewist). */
export const MENU_RETIRED_IDS = [
  "bacon", "chicken", "lf-bacon",
  "nuggets", "tenders", "mozza", "uienringen", "vlammetjes", "bitter", "loempia", "box",
  "saus-bbq", "saus-chili", "saus-knoflook", "saus-joppie", "saus-sate", "saus-andalouse", "saus-truffel", "saus-samurai",
];
/** Sauzen die alleen bij bepaalde gerechten te kiezen zijn: mosterd hoort bij het broodje kroket. */
export const SAUCE_ONLY_FOR: Record<string, string[]> = { "saus-mosterd": ["broodje-kroket"] };
/** Mag deze saus bij dit gerecht? */
export function sauceAllowedFor(sauceId: string, mainId: string): boolean {
  const only = SAUCE_ONLY_FOR[sauceId];
  return !only || only.includes(mainId);
}

export interface MenuItemSeed {
  id: string;
  cat: string;
  art: string;
  img?: string;
  price: number;
  flow?: FlowKey;
  veg?: boolean;
  spice?: number;
  tag?: I18nPair;
  c?: string;
  name: I18nPair;
  d: I18nPair;
  al: string[];
  ing?: I18nPair[];
}

const F = (f: string) => `/images/menu/food/${f}.webp`;
const D = (f: string) => `/images/menu/drank/${f}.webp`;
const sauceD = (nl: string, en: string): I18nPair => I(`${nl}, ${SAUCE_ML} ml.`, `${en}, ${SAUCE_ML} ml.`);

export const DEFAULT_ITEMS: MenuItemSeed[] = [
  { id: "smash", cat: "burgers", art: "burger", img: F("smash"), price: 7.95, flow: "burger", name: I("Smashburger", "Smashburger"), d: I("Een smashed patty met smashsaus, augurk en ui. Simpel en goed.", "One smashed patty with smash sauce, pickles and onion. Simple and good."), al: [...BUN, "mosterd"], ing: [I("Smashsaus", "Smash sauce"), I("Augurk", "Pickles"), I("Ui", "Onion")] },
  { id: "classic", cat: "burgers", art: "burger", img: F("classic"), price: 8.5, flow: "burger", name: I("Cheeseburger", "Cheeseburger"), d: I("Een smashed patty met cheddar, augurk, ui, ketchup en mosterd.", "One smashed patty with cheddar, pickles, onion, ketchup and mustard."), al: [...BUN, "mosterd"], ing: [I("Cheddar", "Cheddar"), I("Augurk", "Pickles"), I("Ui", "Onion"), I("Ketchup", "Ketchup"), I("Mosterd", "Mustard")] },

  { id: "veggie", cat: "burgers", art: "burger", img: F("veggie"), price: 8.5, flow: "burger", veg: true, name: I("Vega burger", "Veggie burger"), d: I("Vegetarische burger met cheddar, sla, tomaat en burgersaus.", "Vegetarian patty with cheddar, lettuce, tomato and burger sauce."), al: [...BUN, "mosterd", "soja"], ing: [I("Cheddar", "Cheddar"), I("Sla", "Lettuce"), I("Tomaat", "Tomato"), I("Burgersaus", "Burger sauce")] },

  { id: "friet-k", cat: "friet", art: "fries", img: F("friet"), price: 3.0, flow: "fries", veg: true, al: [], name: I("Friet klein", "Fries, small"), d: I("Verse friet, krokant gebakken. Kleine portie, met een saus naar keuze.", "Fresh fries, fried crisp. Small portion, with a sauce of your choice.") },
  { id: "friet-m", cat: "friet", art: "fries", img: F("friet"), price: 3.5, flow: "fries", veg: true, al: [], name: I("Friet middel", "Fries, medium"), d: I("Verse friet, krokant gebakken. Normale portie, met een saus naar keuze.", "Fresh fries, fried crisp. Regular portion, with a sauce of your choice.") },
  { id: "friet-g", cat: "friet", art: "fries", img: F("friet"), price: 4.0, flow: "fries", veg: true, al: [], name: I("Friet groot", "Fries, large"), d: I("Verse friet, krokant gebakken. Ruime portie, met een saus naar keuze.", "Fresh fries, fried crisp. Generous portion, with a sauce of your choice.") },

  { id: "lf-pork", cat: "loaded", art: "loaded", img: F("lf-pork"), price: 8.95, flow: "loaded", tag: I("Zomerspecial", "Summer special"), al: ["ei", "mosterd"], name: I("Loaded Pulled Pork", "Loaded Pulled Pork"), d: I("Friet met pulled pork, mayonaise en lente-ui.", "Fries with pulled pork, mayonnaise and spring onion."), ing: [I("Mayonaise", "Mayonnaise"), I("Lente-ui", "Spring onion")] },
  { id: "lf-truffel", cat: "loaded", art: "loaded", img: F("lf-truffel"), price: 8.95, flow: "loaded", al: ["ei", "mosterd", "melk"], name: I("Loaded Truffel", "Loaded Truffle"), d: I("Friet met Parmezaanse kaas en truffelmayo.", "Fries with Parmesan and truffle mayo."), ing: [I("Parmezaanse kaas", "Parmesan"), I("Truffelmayo", "Truffle mayo")] },

  { id: "broodje-frikandel", cat: "broodjes", art: "broodje", price: 3.5, flow: "snack", al: ["gluten", "soja", "selderij"], name: I("Broodje frikandel", "Frikandel roll"), d: I("Frikandel in een zacht broodje, met een saus naar keuze.", "Frikandel in a soft roll, with a sauce of your choice.") },
  { id: "broodje-kroket", cat: "broodjes", art: "broodje", price: 3.5, flow: "snack", al: ["gluten", "melk", "soja", "selderij"], name: I("Broodje kroket", "Croquette roll"), d: I("Rundvleeskroket in een zacht broodje, met mosterd of een andere saus naar keuze.", "Beef croquette in a soft roll, with mustard or another sauce of your choice.") },
  { id: "broodje-kaassouffle", cat: "broodjes", art: "broodje", price: 3.5, flow: "snack", veg: true, al: ["gluten", "melk", "ei"], name: I("Broodje kaassoufflé", "Cheese soufflé roll"), d: I("Kaassoufflé in een zacht broodje, met een saus naar keuze. Vegetarisch.", "Cheese soufflé in a soft roll, with a sauce of your choice. Vegetarian.") },
  { id: "saucijzenbroodje", cat: "broodjes", art: "pastry", price: 2.5, al: ["gluten", "melk", "selderij"], name: I("Saucijzenbroodje", "Sausage roll"), d: I("Bladerdeeg met gekruid gehakt, warm uit de oven.", "Puff pastry with seasoned minced meat, warm from the oven.") },
  { id: "kaasbroodje", cat: "broodjes", art: "pastry", price: 2.25, veg: true, al: ["gluten", "melk", "ei"], name: I("Kaasbroodje", "Cheese roll"), d: I("Bladerdeeg met warme kaas, uit de oven.", "Puff pastry with warm cheese, from the oven.") },

  { id: "nachos", cat: "nachos", art: "nachos", price: 7.5, flow: "loaded", al: ["melk"], name: I("Nacho's", "Nachos"), d: I("Tortillachips met salsa, guacamole, gehakt, zure room en rode ui. Alles hoort erbij; zet uit wat je niet wilt.", "Tortilla chips with salsa, guacamole, minced beef, sour cream and red onion. All included; switch off what you do not want."), ing: [I("Salsa", "Salsa"), I("Guacamole", "Guacamole"), I("Gehakt", "Minced beef"), I("Zure room", "Sour cream"), I("Rode ui", "Red onion")] },

  { id: "tosti-hamkaas", cat: "tosti", art: "tosti", price: 4.5, flow: "loaded", al: ["gluten", "melk"], name: I("Tosti ham-kaas", "Ham and cheese toastie"), d: I("Ham en kaas, goudbruin geroosterd.", "Ham and cheese, toasted golden brown.") },
  { id: "tosti-caprese", cat: "tosti", art: "tosti", price: 4.95, flow: "loaded", veg: true, al: ["gluten", "melk", "noten"], name: I("Tosti caprese", "Caprese toastie"), d: I("Mozzarella, tomaat en basilicumpesto, goudbruin geroosterd.", "Mozzarella, tomato and basil pesto, toasted golden brown.") },

  { id: "saus-curry", cat: "sauzen", art: "dip", c: "#C9472B", price: SAUCE_PRICE, al: ["mosterd", "selderij"], name: I("Curry", "Curry ketchup"), d: sauceD("Bakje curryketchup", "Pot of curry ketchup") },
  { id: "saus-mayo", cat: "sauzen", art: "dip", c: "#F6EDC8", price: SAUCE_PRICE, al: ["ei", "mosterd"], name: I("Mayonaise", "Mayonnaise"), d: sauceD("Bakje mayonaise", "Pot of mayonnaise") },
  { id: "saus-ketchup", cat: "sauzen", art: "dip", c: "#C8231E", price: SAUCE_PRICE, al: [], name: I("Ketchup", "Ketchup"), d: sauceD("Bakje tomatenketchup", "Pot of tomato ketchup") },
  { id: "saus-mosterd", cat: "sauzen", art: "dip", c: "#D8A31A", price: SAUCE_PRICE, al: ["mosterd"], name: I("Mosterd", "Mustard"), d: sauceD("Bakje mosterd (bij het broodje kroket)", "Pot of mustard (with the croquette roll)") },
  { id: "saus-speciaal", cat: "sauzen", art: "dip", c: "#E89A3C", price: 0.5, al: ["ei", "mosterd"], name: I("Speciaal", "Speciaal"), d: sauceD("Bakje speciaalsaus: mayonaise, curry en uitjes", "Pot of speciaal sauce: mayonnaise, curry ketchup and onions") },

  { id: "cola", cat: "drank", art: "can", c: "#D3171F", img: D("cola"), price: 2.0, al: [], name: I("Coca-Cola", "Coca-Cola"), d: I("Blik 33 cl", "Can 33 cl") },
  { id: "zero", cat: "drank", art: "can", c: "#1E1E20", img: D("zero"), price: 2.0, al: [], name: I("Coca-Cola Zero", "Coca-Cola Zero"), d: I("Blik 33 cl", "Can 33 cl") },
  { id: "vanilla", cat: "drank", art: "can", c: "#D8B36A", img: D("vanilla"), price: 2.0, al: [], name: I("Coca-Cola Vanilla", "Coca-Cola Vanilla"), d: I("Blik 33 cl", "Can 33 cl") },
  { id: "cherry", cat: "drank", art: "can", c: "#8E1B3A", img: D("cherry"), price: 2.0, al: [], name: I("Coca-Cola Cherry", "Coca-Cola Cherry"), d: I("Blik 33 cl", "Can 33 cl") },
  { id: "fanta", cat: "drank", art: "can", c: "#F07A12", img: D("fanta"), price: 2.0, al: [], name: I("Fanta Orange", "Fanta Orange"), d: I("Blik 33 cl", "Can 33 cl") },
  { id: "sprite", cat: "drank", art: "can", c: "#1B9A4B", img: D("sprite"), price: 2.0, al: [], name: I("Sprite", "Sprite"), d: I("Blik 33 cl", "Can 33 cl") },
  { id: "icetea", cat: "drank", art: "can", c: "#5FA843", img: D("icetea"), price: 2.0, al: [], name: I("Lipton Ice Tea Green", "Lipton Ice Tea Green"), d: I("Blik 33 cl", "Can 33 cl") },
  { id: "icetea-spark", cat: "drank", art: "can", c: "#E8B414", img: D("icetea-spark"), price: 2.0, al: [], name: I("Lipton Ice Tea Sparkling", "Lipton Ice Tea Sparkling"), d: I("Blik 33 cl", "Can 33 cl") },
  { id: "spa", cat: "drank", art: "bottle", c: "#2E74C9", img: D("spa"), price: 1.5, al: [], name: I("Spa Reine", "Spa Reine"), d: I("Flesje 33 cl, plat water", "Bottle 33 cl, still water") },
  { id: "redbull", cat: "drank", art: "can", c: "#1F3F8F", img: D("redbull"), price: 3.0, al: [], name: I("Red Bull", "Red Bull"), d: I("Blik 25 cl", "Can 25 cl") },
  { id: "redbull-sf", cat: "drank", art: "can", c: "#4A9BD1", img: D("redbull-sf"), price: 3.0, al: [], name: I("Red Bull Sugarfree", "Red Bull Sugarfree"), d: I("Blik 25 cl, zonder suiker", "Can 25 cl, sugar free") },
  { id: "monster-original", cat: "drank", art: "can", c: "#2E8B2E", img: D("monster-original"), price: 3.5, al: [], name: I("Monster Energy", "Monster Energy"), d: I("Blik 50 cl. Het origineel.", "Can 50 cl. The original.") },
  { id: "monster-zero", cat: "drank", art: "can", c: "#3C3C40", img: D("monster-zero"), price: 3.5, al: [], name: I("Monster Zero Sugar", "Monster Zero Sugar"), d: I("Blik 50 cl. Zonder suiker.", "Can 50 cl. Sugar free.") },
  { id: "monster-ultra", cat: "drank", art: "can", c: "#DCDCE0", img: D("monster-ultra"), price: 3.5, al: [], name: I("Monster Ultra", "Monster Ultra"), d: I("Blik 50 cl. Suikervrij, citrus.", "Can 50 cl. Sugar free, citrus.") },
  { id: "monster-violet", cat: "drank", art: "can", c: "#7B3FA0", img: D("monster-violet"), price: 3.5, al: [], name: I("Monster Ultra Violet", "Monster Ultra Violet"), d: I("Blik 50 cl. Suikervrij.", "Can 50 cl. Sugar free.") },
  { id: "monster-pipeline", cat: "drank", art: "can", c: "#E8457A", img: D("monster-pipeline"), price: 3.5, al: [], name: I("Monster Pipeline Punch", "Monster Pipeline Punch"), d: I("Blik 50 cl. Passievrucht, sinaasappel en guave.", "Can 50 cl. Passion fruit, orange and guava.") },
  { id: "monster-pacific", cat: "drank", art: "can", c: "#3A5FBF", img: D("monster-pacific"), price: 3.5, al: [], name: I("Monster Pacific Punch", "Monster Pacific Punch"), d: I("Blik 50 cl. Fruitpunch.", "Can 50 cl. Fruit punch.") },
  { id: "monster-nitro", cat: "drank", art: "can", c: "#B08D57", img: D("monster-nitro"), price: 3.5, al: [], name: I("Monster Nitro", "Monster Nitro"), d: I("Blik 50 cl. Super Dry, extra fris.", "Can 50 cl. Super Dry, extra crisp.") },
];

/** Placeholder-kortingscodes (in de DB beheerbaar). */
export const DEFAULT_CODES: Array<{ code: string; type: "PCT" | "EUR"; value: number }> = [
  { code: "VRIENDEN", type: "PCT", value: 10 },
  { code: "CARDS5", type: "EUR", value: 5 },
];
