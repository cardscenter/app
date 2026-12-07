// Bulk + single-card sync helpers — call from cron routes or manual scripts.

import { prisma } from "@/lib/prisma";
import { getMarktprijs, getMarktprijsReverseHolo } from "@/lib/display-price";
import { fetchAllPagesForSet, fetchSetViaCardLookup, getCard } from "./client";
import {
  isSealedProduct,
  isVariantPattern,
  mapPatternVariantPricing,
  mapPokewalletPricing,
  normalizeCardNumber,
  type PatternVariantPricing,
} from "./pricing";
import { REPRINT_SETS, printedKey, sameCardName, type ReprintSet } from "./reprint-sets";
import { GALLERY_SUBSET_MAPPING, type GallerySubset } from "./set-mapping";
import type { PokewalletCard } from "./types";

/**
 * A PokeWallet card can carry a CardMarket/TCGPlayer product link with an
 * EMPTY price (avg/market_price = null) — the product exists but has no sales
 * data. A naive `prices.length > 0` check treats those as "priced", so when a
 * card_number has two records (e.g. two "Ninetales 16" in Team Up, one blank,
 * one €1.08) the matcher can pick the blank one. These helpers check for an
 * actual usable value so the priced record always wins.
 */
function hasCmValue(c: PokewalletCard): boolean {
  return !!c.cardmarket?.prices?.some(
    (p) => p.variant_type === "normal" && (p.avg != null || p.trend != null || p.low != null),
  );
}
function hasTpValue(c: PokewalletCard): boolean {
  return !!c.tcgplayer?.prices?.some((p) => p.market_price != null);
}

/**
 * Retry-loop voor SQLite locks. Treedt op als de dev-server tegelijk leest:
 * we zien dan SQLITE_BUSY of SocketTimeout. Backoff start op 250ms.
 */
async function withRetry<T>(op: () => Promise<T>, maxAttempts = 6): Promise<T> {
  let delay = 250;
  let lastErr: unknown;
  for (let i = 0; i < maxAttempts; i++) {
    try {
      return await op();
    } catch (e: unknown) {
      const err = e as { code?: string; meta?: { driverAdapterError?: unknown } };
      const isLock = err.code === "SQLITE_BUSY" || err.code === "P1008" || /SocketTimeout|database is locked/i.test(String(e));
      if (!isLock || i === maxAttempts - 1) throw e;
      lastErr = e;
      await new Promise((r) => setTimeout(r, delay));
      delay = Math.min(delay * 2, 4000);
    }
  }
  throw lastErr;
}

interface SyncResult {
  setId: string;
  setName: string;
  pokewalletReturned: number;
  matched: number;
  updated: number;
  unmatched: number;
  variantsSkipped: number;
  sealedSkipped: number;
  fallbackUsed: boolean;
}

/**
 * Refresh all card prices for a single CardSet.
 * Requires CardSet.pokewalletSetId to be set.
 */
export async function syncSetByPokewalletId(cardSetId: string): Promise<SyncResult> {
  const set = await withRetry(() =>
    prisma.cardSet.findUnique({
      where: { id: cardSetId },
      select: { id: true, name: true, pokewalletSetId: true, tcgdexSetId: true },
    }),
  );
  if (!set?.pokewalletSetId) {
    throw new Error(`CardSet ${cardSetId} has no pokewalletSetId mapping`);
  }

  let pwCards: PokewalletCard[];
  let fallbackUsed = false;
  if (set.pokewalletSetId.startsWith("-")) {
    // Negatieve set_ids = CardMarket-only sets. Hun /search is structureel
    // vervuild (matcht kaartnummers uit andere sets), dus halen we ze altijd
    // via /sets/{id} + /cards/{id} op — dat geeft schone CardMarket-EUR data.
    pwCards = await fetchSetViaCardLookup(set.pokewalletSetId);
    fallbackUsed = true;
  } else {
    pwCards = await fetchAllPagesForSet(set.pokewalletSetId);
    if (pwCards.length === 0) {
      // /search returned nothing — typical for brand-new sets not yet indexed.
      // Fall back to /sets endpoint + per-card /cards/:id lookup.
      pwCards = await fetchSetViaCardLookup(set.pokewalletSetId);
      fallbackUsed = true;
    }
  }

  // Herdrukken (Classic Collection) mogen hier niet op nummer gekoppeld worden, zie reprint-sets.ts
  const reprints = set.tcgdexSetId ? REPRINT_SETS[set.tcgdexSetId] : undefined;
  const dbCards = await withRetry(() =>
    prisma.card.findMany({
      where: { cardSetId: set.id, ...(reprints ? { NOT: { localId: { in: Object.keys(reprints.printed) } } } : {}) },
      select: {
        id: true, localId: true, name: true, pokewalletId: true, rarity: true,
        priceOverrideAvg: true, priceOverrideReverseAvg: true,
      },
    }),
  );

  // Group PW cards by normalized card_number, exclude sealed.
  // Pattern-variants (Master Ball / Poke Ball etc) gaan in een aparte map en
  // landen straks als JSON-blob op de basis-card.
  const pwByNum = new Map<string, PokewalletCard[]>();
  const patternsByNum = new Map<string, PatternVariantPricing[]>();
  let variantsSkipped = 0;
  let sealedSkipped = 0;
  for (const pw of pwCards) {
    if (isSealedProduct(pw.card_info.name, pw.card_info.card_number)) {
      sealedSkipped++;
      continue;
    }
    const num = normalizeCardNumber(pw.card_info.card_number);
    if (isVariantPattern(pw.card_info.name)) {
      variantsSkipped++;
      const variant = mapPatternVariantPricing(pw);
      if (variant && variant.tcgUsd != null && variant.tcgUsd > 0) {
        if (!patternsByNum.has(num)) patternsByNum.set(num, []);
        patternsByNum.get(num)!.push(variant);
      }
      continue;
    }
    if (!pwByNum.has(num)) pwByNum.set(num, []);
    pwByNum.get(num)!.push(pw);
  }

  let matched = 0;
  let unmatched = 0;
  const today = todayUtc();
  // Verzamel raw data ipv pre-built PrismaPromises — die kunnen niet
  // hergebruikt worden binnen een retry-loop.
  type CardUpdate = {
    dbCardId: string;
    pwId: string;
    claimed: boolean;
    pricing: ReturnType<typeof mapPokewalletPricing>;
    priceVariantsJson: string | null;
    rarity: string | null;
    priceOverrideAvg: number | null;
    priceOverrideReverseAvg: number | null;
  };
  const pendingUpdates: CardUpdate[] = [];

  // Track pokewalletIds we've claimed in THIS sync to avoid two DB cards
  // (e.g. duplicate set rows or accidental name-collisions) racing for the
  // same pokewallet card record. Pre-fill with IDs already used elsewhere
  // in the DB so we don't trip the unique constraint.
  const claimedPwIds = new Set<string>();
  const existingMappings = await withRetry(() =>
    prisma.card.findMany({
      where: { pokewalletId: { not: null }, cardSetId: { not: set.id } },
      select: { pokewalletId: true },
    }),
  );
  for (const m of existingMappings) if (m.pokewalletId) claimedPwIds.add(m.pokewalletId);

  for (const dbCard of dbCards) {
    const num = normalizeCardNumber(dbCard.localId);
    const rawCandidates = pwByNum.get(num) ?? [];
    if (rawCandidates.length === 0) {
      unmatched++;
      continue;
    }

    // Sort: candidates without parenthetical-modifiers first (e.g. "Eevee - 173"
    // before "Eevee - 173 (Pokemon Center Exclusive)"), then by name length so
    // the most "plain" name wins. Prevents promo-sets accidentally mapping to
    // the special-edition variant when both share the same card_number.
    const candidates = [...rawCandidates].sort((a, b) => {
      const aHasParen = a.card_info.name.includes("(");
      const bHasParen = b.card_info.name.includes("(");
      if (aHasParen !== bHasParen) return aHasParen ? 1 : -1;
      return a.card_info.name.length - b.card_info.name.length;
    });

    // Voorkeur: échte CardMarket-waarde (niet alleen een lege product-link),
    // eerst exacte naam. Daarna TP-waarde voor TP-only sets (SM-Eng, WotC).
    // Pas als laatste val terug op een niet-lege prices-array of kandidaat[0].
    let pw = candidates.find((c) => c.card_info.name === dbCard.name && hasCmValue(c));
    if (!pw) pw = candidates.find((c) => c.card_info.name.includes(num) && hasCmValue(c));
    if (!pw) pw = candidates.find((c) => hasCmValue(c));
    if (!pw) pw = candidates.find((c) => c.card_info.name === dbCard.name && hasTpValue(c));
    if (!pw) pw = candidates.find((c) => hasTpValue(c));
    if (!pw) pw = candidates.find((c) => (c.cardmarket?.prices?.length ?? 0) > 0);
    pw ??= candidates[0];

    matched++;
    const pricing = mapPokewalletPricing(pw);

    // If this pokewalletId is already claimed by another card, skip the
    // pwId update but still apply pricing — pricing comes from the same
    // CardMarket product anyway.
    const pwIdAlreadyClaimed = claimedPwIds.has(pw.id);
    if (!pwIdAlreadyClaimed) claimedPwIds.add(pw.id);

    // Pattern-variants behoren bij dit kaartnummer? Sla op als JSON-blob.
    const patternList = patternsByNum.get(num);
    const priceVariantsJson = patternList && patternList.length > 0 ? JSON.stringify(patternList) : null;

    pendingUpdates.push({
      dbCardId: dbCard.id,
      pwId: pw.id,
      claimed: pwIdAlreadyClaimed,
      pricing,
      priceVariantsJson,
      rarity: dbCard.rarity,
      priceOverrideAvg: dbCard.priceOverrideAvg,
      priceOverrideReverseAvg: dbCard.priceOverrideReverseAvg,
    });
  }

  // Run in batched transactions to avoid SQLite lock contention.
  // Bouw queries opnieuw op binnen elke retry — PrismaPromises kunnen niet
  // hergebruikt worden na een failed transaction.
  // BATCH klein genoeg om binnen Prisma's transaction-timeout te passen op
  // remote libsql (Turso): elke operatie kost ~80-200ms aan RTT, dus 10
  // operaties × 2 (update + history) = 20 ops fits in ~3-4s royaal binnen
  // de 30s timeout. Lokaal SQLite is veel sneller — geen probleem.
  const BATCH = 10;
  const TX_TIMEOUT_MS = 30_000;
  for (let i = 0; i < pendingUpdates.length; i += BATCH) {
    const batch = pendingUpdates.slice(i, i + BATCH);
    await withRetry(() =>
      prisma.$transaction(
        async (tx) => {
          for (const u of batch) {
            const data = u.claimed
              ? { ...u.pricing, priceVariantsJson: u.priceVariantsJson }
              : { pokewalletId: u.pwId, ...u.pricing, priceVariantsJson: u.priceVariantsJson };
            await tx.card.update({ where: { id: u.dbCardId }, data });
            // Snapshot the blended Marktprijs (not raw priceAvg) so the chart
            // shows real daily movement while staying aligned with the UI's
            // displayed market value. Manual overrides are applied inside
            // getMarktprijs so snapshots match the displayed value exactly.
            const snapNormal = getMarktprijs({
              ...u.pricing,
              rarity: u.rarity,
              priceOverrideAvg: u.priceOverrideAvg,
            });
            const snapReverse = getMarktprijsReverseHolo({
              ...u.pricing,
              priceOverrideReverseAvg: u.priceOverrideReverseAvg,
            });
            await tx.cardPriceHistory.upsert({
              where: { cardId_date: { cardId: u.dbCardId, date: today } },
              create: {
                cardId: u.dbCardId,
                date: today,
                priceNormal: snapNormal,
                priceReverse: snapReverse,
              },
              update: {
                priceNormal: snapNormal,
                priceReverse: snapReverse,
              },
            });
          }
        },
        { timeout: TX_TIMEOUT_MS },
      ),
    );
  }

  // If this parent set has a gallery sub-set (Trainer Gallery / Galarian
  // Gallery) in pokewallet, sync those prefixed cards too. They live in the
  // SAME DB CardSet with a "TG"/"GG" prefix, while pokewallet tracks them
  // under a separate set_id.
  const gallery = await getGallerySubsetForSet(set.id);
  const gResult = gallery
    ? await syncGallerySubset(set.id, gallery)
    : { matched: 0, unmatched: 0 };
  if (reprints) {
    const r = await syncReprints(set.id, reprints);
    gResult.matched += r.matched;
    gResult.unmatched += r.unmatched;
  }

  return {
    setId: set.id,
    setName: set.name,
    pokewalletReturned: pwCards.length,
    matched: matched + gResult.matched,
    updated: matched + gResult.matched,
    unmatched: unmatched + gResult.unmatched,
    variantsSkipped,
    sealedSkipped,
    fallbackUsed,
  };
}

/**
 * Look up the gallery sub-set (TG / GG) for a given parent CardSet based on
 * its tcgdexSetId. Returns null if no gallery sub-set exists for this set.
 */
async function getGallerySubsetForSet(cardSetId: string): Promise<GallerySubset | null> {
  const set = await prisma.cardSet.findUnique({
    where: { id: cardSetId },
    select: { tcgdexSetId: true },
  });
  if (!set?.tcgdexSetId) return null;
  return GALLERY_SUBSET_MAPPING[set.tcgdexSetId] ?? null;
}

/**
 * Sync gallery-prefix cards (TG / GG) in a parent set against pokewallet's
 * gallery sub-set. Matches by numeric suffix after stripping the prefix.
 */
async function syncGallerySubset(
  parentCardSetId: string,
  gallery: GallerySubset,
): Promise<{ matched: number; unmatched: number }> {
  const pwCards = await fetchAllPagesForSet(gallery.pokewalletSetId);
  if (pwCards.length === 0) return { matched: 0, unmatched: 0 };

  const prefix = gallery.prefix;
  const dbCards = await withRetry(() =>
    prisma.card.findMany({
      where: {
        cardSetId: parentCardSetId,
        OR: [
          { localId: { startsWith: prefix } },
          { localId: { startsWith: prefix.toLowerCase() } },
        ],
      },
      select: {
        id: true, localId: true, name: true, pokewalletId: true, rarity: true,
        priceOverrideAvg: true, priceOverrideReverseAvg: true,
      },
    }),
  );

  // Pokewallet gallery cards have card_numbers like "TG01/TG30" or "GG15/GG70".
  // Strip any leading letters + "/..." suffix + leading zeros to match our
  // DB's localId numeric part.
  const stripPrefix = (s: string | null | undefined): string =>
    (s ?? "").replace(/^[A-Z]+/i, "").split("/")[0].replace(/^0+/, "") || "0";

  const pwByNum = new Map<string, PokewalletCard[]>();
  for (const pw of pwCards) {
    if (isSealedProduct(pw.card_info.name, pw.card_info.card_number)) continue;
    if (isVariantPattern(pw.card_info.name)) continue;
    const num = stripPrefix(pw.card_info.card_number);
    if (!pwByNum.has(num)) pwByNum.set(num, []);
    pwByNum.get(num)!.push(pw);
  }

  return writeSubset(dbCards, (c) => pwByNum.get(stripPrefix(c.localId)) ?? []);
}

/**
 * Herdrukken (Classic Collection) koppelen op het gedrukte nummer EN de naam. Klopt de naam niet, dan slaan we de kaart
 * over: liever geen prijs dan die van een andere kaart.
 */
async function syncReprints(cardSetId: string, def: ReprintSet): Promise<{ matched: number; unmatched: number }> {
  const pwCards = await fetchAllPagesForSet(def.pokewalletSetId);
  if (pwCards.length === 0) return { matched: 0, unmatched: 0 };
  const dbCards = await withRetry(() =>
    prisma.card.findMany({ where: { cardSetId, localId: { in: Object.keys(def.printed) } }, select: SUBSET_SELECT }),
  );
  const byNum = new Map<string, PokewalletCard[]>();
  for (const pw of pwCards) {
    if (!pw.card_info.card_number?.includes("/")) continue;
    const k = printedKey(pw.card_info.card_number);
    byNum.set(k, [...(byNum.get(k) ?? []), pw]);
  }
  return writeSubset(dbCards, (c) => (byNum.get(printedKey(def.printed[c.localId ?? ""])) ?? []).filter((pw) => sameCardName(pw.card_info.name, c.name)));
}

const SUBSET_SELECT = {
  id: true, localId: true, name: true, pokewalletId: true, rarity: true,
  priceOverrideAvg: true, priceOverrideReverseAvg: true,
} as const;
interface SubsetCard {
  id: string; localId: string | null; name: string; pokewalletId: string | null; rarity: string | null;
  priceOverrideAvg: number | null; priceOverrideReverseAvg: number | null;
}

/** Prijzen en dagsnapshot wegschrijven voor een deel van een set; `candidatesFor` bepaalt de koppeling. */
async function writeSubset(
  dbCards: SubsetCard[],
  candidatesFor: (card: SubsetCard) => PokewalletCard[],
): Promise<{ matched: number; unmatched: number }> {
  const claimedPwIds = new Set<string>();
  const existing = await withRetry(() =>
    prisma.card.findMany({
      where: { pokewalletId: { not: null } },
      select: { pokewalletId: true },
    }),
  );
  for (const m of existing) if (m.pokewalletId) claimedPwIds.add(m.pokewalletId);

  type Pending = {
    dbCardId: string; pwId: string; claimed: boolean;
    pricing: ReturnType<typeof mapPokewalletPricing>;
    rarity: string | null;
    priceOverrideAvg: number | null;
    priceOverrideReverseAvg: number | null;
  };
  const pending: Pending[] = [];
  let matched = 0;
  let unmatched = 0;

  for (const dbCard of dbCards) {
    const candidates = candidatesFor(dbCard);
    if (candidates.length === 0) { unmatched++; continue; }
    let pw = candidates.find((c) => c.card_info.name === dbCard.name && hasCmValue(c));
    if (!pw) pw = candidates.find((c) => hasCmValue(c));
    if (!pw) pw = candidates.find((c) => c.card_info.name === dbCard.name && hasTpValue(c));
    if (!pw) pw = candidates.find((c) => hasTpValue(c));
    if (!pw) pw = candidates.find((c) => (c.cardmarket?.prices?.length ?? 0) > 0);
    pw ??= candidates[0];
    matched++;
    const pwIdAlreadyClaimed = claimedPwIds.has(pw.id);
    if (!pwIdAlreadyClaimed) claimedPwIds.add(pw.id);
    pending.push({
      dbCardId: dbCard.id,
      pwId: pw.id,
      claimed: pwIdAlreadyClaimed,
      pricing: mapPokewalletPricing(pw),
      rarity: dbCard.rarity,
      priceOverrideAvg: dbCard.priceOverrideAvg,
      priceOverrideReverseAvg: dbCard.priceOverrideReverseAvg,
    });
  }

  const today = todayUtc();
  // Zelfde reden als hierboven: kleinere BATCH + interactive transaction
  // met expliciete timeout voor remote libsql (Turso).
  const BATCH = 10;
  const TX_TIMEOUT_MS = 30_000;
  for (let i = 0; i < pending.length; i += BATCH) {
    const batch = pending.slice(i, i + BATCH);
    await withRetry(() =>
      prisma.$transaction(
        async (tx) => {
          for (const u of batch) {
            const data = u.claimed
              ? u.pricing
              : { pokewalletId: u.pwId, ...u.pricing };
            await tx.card.update({ where: { id: u.dbCardId }, data });
            const snapNormal = getMarktprijs({
              ...u.pricing, rarity: u.rarity, priceOverrideAvg: u.priceOverrideAvg,
            });
            const snapReverse = getMarktprijsReverseHolo({
              ...u.pricing, priceOverrideReverseAvg: u.priceOverrideReverseAvg,
            });
            await tx.cardPriceHistory.upsert({
              where: { cardId_date: { cardId: u.dbCardId, date: today } },
              create: { cardId: u.dbCardId, date: today, priceNormal: snapNormal, priceReverse: snapReverse },
              update: { priceNormal: snapNormal, priceReverse: snapReverse },
            });
          }
        },
        { timeout: TX_TIMEOUT_MS },
      ),
    );
  }

  return { matched, unmatched };
}

/**
 * Refresh a single card by its PokeWallet ID.
 * Used for on-demand refresh when a user views a stale card.
 */
export async function syncSingleCard(cardId: string): Promise<boolean> {
  const card = await prisma.card.findUnique({
    where: { id: cardId },
    select: { id: true, pokewalletId: true, rarity: true },
  });
  if (!card?.pokewalletId) return false;

  const pw = await getCard(card.pokewalletId);
  const pricing = mapPokewalletPricing(pw);

  await prisma.card.update({
    where: { id: cardId },
    data: pricing,
  });

  const today = todayUtc();
  const snapNormal = getMarktprijs({ ...pricing, rarity: card.rarity });
  const snapReverse = getMarktprijsReverseHolo(pricing);
  await prisma.cardPriceHistory.upsert({
    where: { cardId_date: { cardId, date: today } },
    create: {
      cardId,
      date: today,
      priceNormal: snapNormal,
      priceReverse: snapReverse,
    },
    update: {
      priceNormal: snapNormal,
      priceReverse: snapReverse,
    },
  });

  return true;
}

function todayUtc(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}
