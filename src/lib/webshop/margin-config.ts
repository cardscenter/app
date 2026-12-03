/**
 * Webshop-margeregeling (2026-12-04), pure rekenregels (geen server-imports, ook client-bruikbaar).
 *
 * Losse kaarten zijn ingekocht bij particulieren en vallen onder de margeregeling met globalisatie
 * (akkoord boekhouder): per kwartaal btw = (omzet margegoederen - inkoop margegoederen) x 21/121.
 * Een negatieve marge schuift door naar het volgende kwartaal van hetzelfde jaar.
 * Sealed producten en accessoires vallen onder de gewone 21%.
 */

export const VAT_RATE = 0.21;
export const MARGIN_TAG = "marge";
export const VAT_FRACTION = VAT_RATE / (1 + VAT_RATE); // 21/121

// Producttypes van losse kaarten (zelfde lijst als bij het taggen); vangnet voor bestellingen van vóór de tag
// of voor producten die inmiddels verwijderd zijn.
export const MARGIN_PRODUCT_TYPES = new Set([
  "Reverse Holo", "Common", "Uncommon", "Ultra Rare", "Holo Rare", "Promo", "Rare", "Secret Rare", "Illustration Rare",
  "Double Rare", "Super Rare", "Starlight Rare", "Special Illustration Rare", "Poké Ball Reverse Holo",
  "Master Ball Reverse Holo", "Collector's Rare", "Energy Reverse Holo", "Quarter Century Rare", "Ball Reverse Holo",
  "Cosmos Holo", "Shiny Vault", "Trainer Gallery", "Shiny Rare", "Legendary", "Prismatic Secret Rare", "Ultimate Rare",
  "Enchanted", "Platinum Secret Rare", "Epic", "Galarian Gallery", "Gebruikte Kaart", "Ace Spec", "Pikachu Rare",
  "Classic Collection", "Shiny Ultra Rare", "Rocket Reverse Holo", "Amazing Rare", "Iconic", "Golden Metal",
  "Futuristic Rare", "Ditto", "Ghost Rare", "Live Code Card", "Oversized", "Bulk", "Kaarten Bundel", "Tweedekans",
  "Mystery Box",
]);

const CARD_TITLE = /^.+ - [A-Za-z0-9/-]+ - .+/;

/** Hoort deze bestelregel bij de margegoederen? Tag wint; anders producttype of de kaarttitel ("Set - 001/084 - Naam"). */
export function isMarginLine(line: { productType?: string | null; vendor?: string | null; title?: string | null; tags?: string[] | null }): boolean {
  if (line.tags?.some((t) => t.toLowerCase() === MARGIN_TAG)) return true;
  const type = (line.productType ?? "").trim();
  if (type) return MARGIN_PRODUCT_TYPES.has(type);
  return CARD_TITLE.test(line.title ?? "") && (line.vendor ?? "Pokémon") === "Pokémon";
}

export const round2 = (n: number) => Math.round(n * 100) / 100;

export function quarterOf(isoDate: string): { year: number; quarter: number; key: string } {
  const year = Number(isoDate.slice(0, 4));
  const quarter = Math.floor((Number(isoDate.slice(5, 7)) - 1) / 3) + 1;
  return { year, quarter, key: `${year}-K${quarter}` };
}

export interface PayoutSpecLike {
  date: string;
  amount: number;
  marge: number;
  normaal: number;
  ship: number;
  refundMarge: number;
  refundNormaal: number;
  refundShip: number;
  fees: number;
  adjust: number;
  other: number;
}

/** De regels waarin een uitbetaling in Jortt gesplitst wordt; de som is exact het bankbedrag. */
export function payoutLines(p: PayoutSpecLike) {
  return [
    { key: "marge", label: "Omzet margekaarten (marge, geen btw op factuur)", amount: p.marge },
    { key: "normaal", label: "Omzet 21%-producten (incl. btw)", amount: p.normaal },
    { key: "ship", label: "Verzendkosten (incl. btw)", amount: p.ship },
    { key: "refundMarge", label: "Terugbetaald margekaarten", amount: p.refundMarge },
    { key: "refundNormaal", label: "Terugbetaald 21%-producten", amount: p.refundNormaal },
    { key: "refundShip", label: "Terugbetaald verzendkosten", amount: p.refundShip },
    { key: "adjust", label: "Correcties (chargebacks e.d.)", amount: p.adjust },
    { key: "other", label: "Overig", amount: p.other },
    { key: "fees", label: "Shopify Payments-kosten", amount: p.fees },
  ].filter((l) => Math.abs(l.amount) >= 0.005);
}

export interface CardmarketMonthLike {
  month: string; // "2026-11"
  deposits: number;
  endBalance: number;
  startBalance: number | null;
}

/** Inkoop per Cardmarket-maand: overgemaakt - (eindsaldo - beginsaldo). Beginsaldo = eindsaldo vorige ingevoerde maand. */
export function cardmarketPurchases(months: CardmarketMonthLike[]) {
  const sorted = [...months].sort((a, b) => a.month.localeCompare(b.month));
  let prevEnd: number | null = null;
  return sorted.map((m) => {
    const begin = prevEnd ?? m.startBalance ?? 0;
    prevEnd = m.endBalance;
    return { ...m, begin: round2(begin), purchases: round2(m.deposits - (m.endBalance - begin)) };
  });
}

export interface QuarterRow {
  key: string;
  year: number;
  quarter: number;
  payouts: number;
  marginRevenue: number; // omzet margekaarten na terugbetalingen
  normalRevenue: number; // omzet 21%-producten + verzending na terugbetalingen
  cardmarket: number;
  otherPurchases: number;
  purchases: number;
  carriedIn: number; // negatieve marge uit het vorige kwartaal (<= 0)
  margin: number; // marge na doorschuiven
  vat: number; // btw over de marge
  vatWithoutScheme: number; // ter vergelijking: 21% over de hele omzet margekaarten
  carriedOut: number; // negatieve marge naar het volgende kwartaal (<= 0)
}

/**
 * Kwartaaloverzicht voor één jaar. `carryIn` = negatieve marge die eind vorig jaar nog openstond (<= 0); die
 * mag door naar het nieuwe jaar (akkoord boekhouder 2026-12-04). Gebruik `quarterSummaryFrom` om dat uit te rekenen.
 */
export function quarterSummary(
  year: number,
  payouts: PayoutSpecLike[],
  cardmarket: { month: string; purchases: number }[],
  other: { date: string; amount: number }[],
  carryIn = 0,
): QuarterRow[] {
  const rows: QuarterRow[] = [1, 2, 3, 4].map((quarter) => ({
    key: `${year}-K${quarter}`, year, quarter, payouts: 0, marginRevenue: 0, normalRevenue: 0, cardmarket: 0, otherPurchases: 0,
    purchases: 0, carriedIn: 0, margin: 0, vat: 0, vatWithoutScheme: 0, carriedOut: 0,
  }));
  const at = (iso: string) => (Number(iso.slice(0, 4)) === year ? rows[quarterOf(iso).quarter - 1] : null);
  for (const p of payouts) {
    const r = at(p.date);
    if (!r) continue;
    r.payouts++;
    r.marginRevenue += p.marge + p.refundMarge;
    r.normalRevenue += p.normaal + p.refundNormaal + p.ship + p.refundShip;
  }
  for (const c of cardmarket) { const r = at(`${c.month}-01`); if (r) r.cardmarket += c.purchases; }
  for (const o of other) { const r = at(o.date); if (r) r.otherPurchases += o.amount; }
  let carry = Math.min(0, carryIn);
  for (const r of rows) {
    r.marginRevenue = round2(r.marginRevenue);
    r.normalRevenue = round2(r.normalRevenue);
    r.cardmarket = round2(r.cardmarket);
    r.otherPurchases = round2(r.otherPurchases);
    r.purchases = round2(r.cardmarket + r.otherPurchases);
    r.carriedIn = round2(carry);
    const m = r.marginRevenue - r.purchases + carry;
    r.margin = round2(Math.max(0, m));
    r.carriedOut = round2(Math.min(0, m));
    carry = r.carriedOut;
    r.vat = round2(r.margin * VAT_FRACTION);
    r.vatWithoutScheme = round2(Math.max(0, r.marginRevenue) * VAT_FRACTION);
  }
  return rows;
}

/**
 * Kwartaaloverzicht van `year`, met de negatieve marge die vanaf het eerste jaar met gegevens via de jaargrenzen
 * is doorgeschoven. Geef alle gegevens mee (alle jaren), de functie filtert per jaar.
 */
export function quarterSummaryFrom(
  year: number,
  payouts: PayoutSpecLike[],
  cardmarket: { month: string; purchases: number }[],
  other: { date: string; amount: number }[],
): QuarterRow[] {
  const years = [
    ...payouts.map((p) => Number(p.date.slice(0, 4))),
    ...cardmarket.map((c) => Number(c.month.slice(0, 4))),
    ...other.map((o) => Number(o.date.slice(0, 4))),
  ];
  const first = years.length ? Math.min(...years, year) : year;
  let carry = 0;
  for (let y = first; y < year; y++) {
    const rows = quarterSummary(y, payouts, cardmarket, other, carry);
    carry = rows[3].carriedOut;
  }
  return quarterSummary(year, payouts, cardmarket, other, carry);
}

/** Tekst om in Jortt te plakken of te bewaren: één regel per onderdeel. */
export function payoutClipboardText(p: PayoutSpecLike, fmt: (n: number) => string) {
  const lines = payoutLines(p).map((l) => `${l.label}\t${fmt(l.amount)}`);
  return [`Shopify-uitbetaling ${p.date}\t${fmt(p.amount)}`, ...lines].join("\n");
}
