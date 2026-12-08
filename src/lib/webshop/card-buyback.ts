import "server-only";
import { createHash } from "crypto";
import { prisma } from "@/lib/prisma";
import { getCardImageUrl } from "@/lib/card-image";
import { getAppUrl } from "@/lib/email/layout";
import { BUYBACK_ERA_START, checkBuybackEligibility, getAvailableVariants, getBuybackPrice, isBulkOnlyRarity } from "@/lib/buyback-pricing";
import { printedKey, printedNumber } from "@/lib/pokewallet/reprint-sets";
import { CARD_BUYBACK_RULES, CARD_STATE, type CardCatalog, type CatalogCard, type CatalogSet } from "./card-buyback-config";
import { TERMS_LABEL, TERMS_TEXT, TERMS_VERSION } from "./card-buyback-terms";
import images from "./card-images.json";
import { hits } from "./rate-limit";

/**
 * Kaartenlijst met inkoopprijzen voor de verkooppagina van de webshop. Wordt uit de database opgebouwd en een uur in het
 * geheugen gehouden (de prijzen veranderen één keer per nacht). De pagina en de aanvraag gebruiken dezelfde lijst, dus
 * de klant ziet precies het bedrag waarmee we rekenen. De marktprijs zelf gaat niet mee naar buiten.
 * Beelden: de stills uit de webshop waar die bestaan (card-images.json), anders de scan van de app.
 */

const CDN = "https://cdn.shopify.com/s/files/1/0581/8400/7836/files/";
const TTL = 60 * 60 * 1000;
const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");
const bare = (s: string) => s.replace(/^[A-Z]*0*/i, "");
const IMAGES = images as unknown as { totals: Record<string, string>; stills: Record<string, Record<string, [string, string]>> };

const g = globalThis as unknown as { __cardCatalog?: { data: CardCatalog; at: number }; __cardCatalogBusy?: Promise<CardCatalog> };

function pickImage(setCode: string, card: { name: string; localId: string | null; imageUrl: string | null; imageUrlFull: string | null; imageMirrorKey: string | null }, printed: string | null): string {
  const still = IMAGES.stills[setCode]?.[printed ? printedKey(printed) : bare(card.localId ?? "")];
  if (still) {
    const a = still[1], b = norm(card.name);
    if (a.includes(b) || b.includes(a)) return `s${still[0]}`;
  }
  const url = getCardImageUrl(card, "low");
  return !url ? "" : url.startsWith("/api/uploads/") ? `a${url.slice("/api/uploads/".length)}` : url;
}

async function buildCatalog(): Promise<CardCatalog> {
  const rows = await prisma.card.findMany({
    where: { cardSet: { releaseDate: { gte: BUYBACK_ERA_START }, NOT: [{ name: { startsWith: "McDonald" } }, { name: { contains: "Futsal" } }] } },
    select: {
      id: true, name: true, localId: true, rarity: true, variants: true, imageUrl: true, imageUrlFull: true, imageMirrorKey: true,
      priceAvg: true, priceLow: true, priceTrend: true, priceAvg7: true, priceAvg30: true, priceReverseAvg: true,
      priceTcgplayerNormalMarket: true, priceTcgplayerHolofoilMarket: true, priceOverrideAvg: true, priceUpdatedAt: true,
      cardSetId: true,
    },
    orderBy: { id: "asc" },
  });
  const dbSets = await prisma.cardSet.findMany({ where: { releaseDate: { gte: BUYBACK_ERA_START } }, select: { id: true, name: true, tcgdexSetId: true, releaseDate: true } });
  const setById = new Map(dbSets.map((s) => [s.id, s]));
  const sets: CatalogSet[] = [], index = new Map<string, number>(), cards: CatalogCard[] = [];
  for (const c of rows) {
    const set = setById.get(c.cardSetId);
    if (!set || !c.localId) continue;
    const code = set.tcgdexSetId ?? set.id;
    let i = index.get(set.id);
    if (i === undefined) { i = sets.length; index.set(set.id, i); sets.push([code, set.name, set.releaseDate ?? "", IMAGES.totals[norm(set.name)] ?? ""]); }
    // herdrukken tonen we met het nummer dat op de kaart staat (004/102)
    const printed = printedNumber(set.tcgdexSetId, c.localId);
    let state: CatalogCard[5] = CARD_STATE.no, cents = 0;
    if (isBulkOnlyRarity(c.rarity)) state = CARD_STATE.bulk;
    else {
      // alleen de gewone uitvoering; een twijfelachtige prijs valt hier al weg (buyback-price-check.ts)
      const v = getAvailableVariants({ ...c, releaseDate: set.releaseDate }).find((x) => !x.isReverse);
      if (v && checkBuybackEligibility(v.price, set.releaseDate, c.rarity).eligible) {
        cents = Math.round(getBuybackPrice(v.price) * 100);
        if (cents > 0) state = CARD_STATE.ok;
      }
    }
    cards.push([c.id, c.name, printed ?? c.localId, i, cents, state, pickImage(code, c, printed)]);
  }
  const v = createHash("sha1").update(JSON.stringify([CARD_BUYBACK_RULES, cards.map((c) => [c[0], c[4], c[5]])])).digest("hex").slice(0, 12);
  return { v, rules: CARD_BUYBACK_RULES, terms: { version: TERMS_VERSION, label: TERMS_LABEL.nl, text: TERMS_TEXT.nl }, cdn: CDN, app: getAppUrl(), sets, cards };
}

export async function getCardCatalog(): Promise<CardCatalog> {
  const c = g.__cardCatalog;
  if (c && Date.now() - c.at < TTL) return c.data;
  g.__cardCatalogBusy ??= buildCatalog()
    .then((data) => { g.__cardCatalog = { data, at: Date.now() }; return data; })
    .finally(() => { g.__cardCatalogBusy = undefined; });
  // verlopen maar hooguit drie uur oud: meteen antwoorden en op de achtergrond verversen
  if (c && Date.now() - c.at < 3 * TTL) { g.__cardCatalogBusy.catch((e) => console.error("[card-buyback] verversen mislukt:", (e as Error).message)); return c.data; }
  return g.__cardCatalogBusy;
}

/** true = toegestaan. Zelfde grenzen als de bulkaanvraag, eigen teller. */
export function cardBuybackRateLimit(ip: string, email: string): boolean {
  return hits("cb:all", 60 * 60 * 1000, 60)
    && hits(`cb:ip10:${ip}`, 10 * 60 * 1000, 5)
    && hits(`cb:ipd:${ip}`, 24 * 60 * 60 * 1000, 20)
    && hits(`cb:mail:${email}`, 24 * 60 * 60 * 1000, 3);
}
