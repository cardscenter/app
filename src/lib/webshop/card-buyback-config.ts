import { z } from "zod";
import { BUYBACK_RATE, DAGPRIJS_FACTOR, MAX_BUYBACK_MARKTPRIJS, MAX_COPIES_PER_CARD, MINIMUM_COLLECTION_VALUE } from "@/lib/buyback-pricing";
import { isValidIbanFormat } from "@/lib/validations/iban";

/**
 * Losse kaarten verkopen via de webshop (cards-center.nl), 2026-12-08: pure regels, schema en berekening.
 * De klant stuurt alleen kaart-ids en aantallen; het bedrag rekent de server uit met dezelfde catalogus als de pagina.
 */

/** ok = kopen we in, bulk = gaat via de bulkcalculator, no = kopen we nu niet in (te duur, geen of twijfelachtige prijs) */
export const CARD_STATE = { ok: 0, bulk: 1, no: 2 } as const;

/** [id, naam, nummer, index in sets, inkoopprijs in centen, status, beeld] */
export type CatalogCard = [string, string, string, number, number, 0 | 1 | 2, string];
/** [setcode, naam, releasedatum, aantal kaarten in de set of ""] */
export type CatalogSet = [string, string, string, string];

export interface CardCatalog {
  /** vingerafdruk van de prijzen; verandert die, dan haalt de pagina de lijst opnieuw op */
  v: string;
  rules: { rate: number; min: number; maxQty: number };
  terms: { version: string; /** de versie zoals de klant hem leest */ label: string; text: [string, string[]][] };
  cdn: string;
  app: string;
  sets: CatalogSet[];
  cards: CatalogCard[];
}

export const CARD_BUYBACK_RULES = { rate: BUYBACK_RATE, min: MINIMUM_COLLECTION_VALUE, maxQty: MAX_COPIES_PER_CARD };
export { DAGPRIJS_FACTOR, MAX_BUYBACK_MARKTPRIJS };

export const cardBuybackSchema = z.object({
  v: z.literal(1),
  locale: z.string().max(10).optional(),
  firstName: z.string().trim().min(1).max(60),
  lastName: z.string().trim().min(1).max(80),
  email: z.string().trim().toLowerCase().email().max(160),
  phone: z.string().trim().max(30).optional().default(""),
  iban: z.string().max(42).refine(isValidIbanFormat, "iban"),
  holder: z.string().trim().min(2).max(120),
  nearMint: z.literal(true),
  centering: z.literal(true),
  english: z.literal(true),
  genuine: z.literal(true),
  terms: z.literal(true),
  /** versie van de verkoopvoorwaarden die de klant zag */
  termsVersion: z.string().max(40),
  items: z.array(z.tuple([z.string().min(1).max(60), z.number().int().min(1).max(MAX_COPIES_PER_CARD)])).min(1).max(500)
    .refine((l) => new Set(l.map((x) => x[0])).size === l.length, "dubbel"),
  /** het bedrag dat de klant zag; wijkt het af, dan versturen we niets en ververst de pagina de prijzen */
  clientTotal: z.number(),
  /** markt-prefix op de webshop, bv. /de-de */
  root: z.string().max(12).regex(/^(\/[a-z]{2}(-[a-z]{2})?)?$/).optional().default(""),
  /** honeypot */
  website: z.string().max(200).optional(),
  elapsed: z.number().optional(),
});
export type CardBuybackInput = z.infer<typeof cardBuybackSchema>;

export interface BuybackLine { id: string; name: string; set: string; label: string; qty: number; unitCents: number; img: string }
export interface BuybackCalc { lines: BuybackLine[]; totalCents: number; count: number; /** kaarten die we (nu) niet inkopen */ refused: string[] }

/** 024/159, SWSH129, of alleen het nummer als we het aantal kaarten van de set niet kennen */
export function cardLabel(nr: string, total: string): string {
  const num = /^\d+$/.test(nr) ? nr.padStart(3, "0") : nr;
  return total && /^\d+$/.test(nr) ? `${num}/${total}` : num;
}

export function cardImage(catalog: Pick<CardCatalog, "cdn" | "app">, img: string, width = 160): string {
  if (img[0] === "s") return `${catalog.cdn}${img.slice(1)}${img.includes("?") ? "&" : "?"}width=${width}`;
  if (img[0] === "a") return `${catalog.app}/api/uploads/${img.slice(1)}`;
  return img;
}

export function calculateCardBuyback(catalog: CardCatalog, items: [string, number][]): BuybackCalc {
  const byId = new Map(catalog.cards.map((c) => [c[0], c]));
  const calc: BuybackCalc = { lines: [], totalCents: 0, count: 0, refused: [] };
  for (const [id, qty] of items) {
    const c = byId.get(id);
    if (!c || c[5] !== CARD_STATE.ok || c[4] <= 0) { calc.refused.push(id); continue; }
    const set = catalog.sets[c[3]];
    calc.lines.push({ id, name: c[1], set: set[1], label: cardLabel(c[2], set[3]), qty, unitCents: c[4], img: cardImage(catalog, c[6]) });
    calc.totalCents += c[4] * qty;
    calc.count += qty;
  }
  return calc;
}
