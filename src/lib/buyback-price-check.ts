/**
 * Controle op foute marktprijzen vóór we een kaart automatisch inkopen (2026-12-08). Puur, client-importable.
 *
 * getMarktprijs middelt Cardmarket en TCGplayer. Eén vervuilde bron (graded verkoop, verkeerd gekoppeld product)
 * kan zo'n gemiddelde flink optrekken: Golisopod GX sm3-129 stond op €11,03 terwijl TCGplayer €4,68 aangaf.
 * Voor tonen is dat vervelend, voor inkopen kost het geld. Daarom: bij twijfel kopen we de kaart niet in.
 * Een te lage prijs is voor ons geen risico en houden we niet tegen.
 */

export const PRICE_MAX_AGE_DAYS = 7;
/** Marktprijs mag hooguit zoveel keer de laagste vergelijkingsprijs zijn... */
export const PRICE_MAX_RATIO = 1.5;
/** ...en een verschil tot dit bedrag negeren we (goedkope kaarten schommelen procentueel veel). */
export const PRICE_MIN_GAP = 1;
/** Vanaf deze marktprijs is een tweede bron (TCGplayer) verplicht. */
export const PRICE_NEEDS_SECOND_SOURCE = 5;
const USD_TO_EUR = 0.92; // zelfde koers als display-price.ts

export type PriceDoubt = "deviates" | "stale" | "single_source";

export interface PriceCheckFields {
  priceAvg30?: number | null;
  priceReverseAvg30?: number | null;
  priceTcgplayerNormalMarket?: number | null;
  priceTcgplayerHolofoilMarket?: number | null;
  priceTcgplayerReverseMarket?: number | null;
  priceOverrideAvg?: number | null;
  priceOverrideReverseAvg?: number | null;
  /** undefined = niet opgevraagd, dan slaan we de leeftijdscontrole over; null = nooit bijgewerkt */
  priceUpdatedAt?: Date | string | null;
}

/** null = prijs is betrouwbaar genoeg om automatisch op in te kopen. */
export function getPriceDoubt(card: PriceCheckFields, price: number, isReverse: boolean, now: number = Date.now()): PriceDoubt | null {
  // met de hand gezette prijs: die hebben we zelf gecontroleerd
  if ((isReverse ? card.priceOverrideReverseAvg : card.priceOverrideAvg) != null) return null;

  if (card.priceUpdatedAt !== undefined) {
    const at = card.priceUpdatedAt ? new Date(card.priceUpdatedAt).getTime() : NaN;
    if (!(now - at <= PRICE_MAX_AGE_DAYS * 24 * 60 * 60 * 1000)) return "stale";
  }

  const usd = isReverse ? card.priceTcgplayerReverseMarket : card.priceTcgplayerHolofoilMarket ?? card.priceTcgplayerNormalMarket;
  const tcgplayer = usd && usd > 0 ? usd * USD_TO_EUR : null;
  const avg30 = (isReverse ? card.priceReverseAvg30 : card.priceAvg30) || null;
  const refs = [tcgplayer, avg30].filter((v): v is number => v != null && v > 0);
  if (refs.length) {
    const lowest = Math.min(...refs);
    if (price > lowest * PRICE_MAX_RATIO && price - lowest > PRICE_MIN_GAP) return "deviates";
  }
  if (tcgplayer == null && price >= PRICE_NEEDS_SECOND_SOURCE) return "single_source";
  return null;
}
