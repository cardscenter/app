---
name: pokewallet-api
description: Use whenever working with the PokeWallet API (api.pokewallet.io) — pricing fetches, sync code, schema changes, debugging price issues, building bulk refreshers, or anything touching src/lib/pokewallet/. Contains all endpoints, rate limits, data shapes, and architectural decisions for this project.
user_invocable: false
---

# PokeWallet API — Cards Center integratie

PokeWallet (api.pokewallet.io) is **dé primaire pricing-bron** voor Cards Center. Verving pokemontcg.io en de meeste TCGdex pricing-functionaliteit. Geactiveerd na veel testen op 2026-04-19 omdat het als enige bron volledige reverse-holo data biedt.

## Waarom PokeWallet (samenvatting van de research)

We hebben 4 bronnen vergeleken voor de "Klink Black Bolt #139" bug-kaart (toonde €14,31 i.p.v. werkelijke €4,80):

| bron | Klink #139 avg | RH-data | Actueel |
|---|---|---|---|
| TCGdex (vorige primary) | €14,31 ❌ | ✓ | dagelijks |
| pokemontcg.io | €4,60 | ✓ | stale (vaak 5+ mnd) |
| tcggo | €4,84 | ❌ **geen RH** | live |
| **PokeWallet** | **€4,52** ✅ | **✓ live** | live |

PokeWallet won omdat het als enige (a) live is én (b) volledige RH-data heeft per CardMarket variant_type.

## Authentication

**ALTIJD via env-variabele**, nooit hardcoded:

```bash
# .env.local
POKEWALLET_API_KEY=pk_live_xxxxxxxxxxxxxxxxxxxxxxxxx
```

```ts
// In code
const apiKey = process.env.POKEWALLET_API_KEY;
if (!apiKey) throw new Error("POKEWALLET_API_KEY not configured");

const res = await fetch(url, {
  headers: { "X-API-Key": apiKey, "Content-Type": "application/json" },
});
```

Key-formaat: `pk_live_<43+ hex chars>`. Gebruik HTTP-header `X-API-Key` (NIET `Authorization: Bearer`).

## Rate Limits — PRO tier (actief sinds 2026-04-19)

- **5.000 calls/uur** = 120.000/dag = 3.600.000/maand
- Per-minute caps onbekend — bouw rate-limiter in code als veiligheidsnet (bv. max 1000/min)
- Bij `429`: respect `Retry-After` header indien aanwezig, anders exponential backoff (start 1s, max 60s)

## Skill self-management (geautoriseerd door user 2026-04-19)

**Je mag deze skill direct bijwerken zonder toestemming te vragen** wanneer je nieuwe inzichten ontdekt over de PokeWallet API tijdens werk:
- Endpoint-gedrag dat anders blijkt dan gedocumenteerd
- Nieuwe valkuilen of edge cases
- Verschillen tussen wat docs zeggen en wat de API daadwerkelijk doet
- Optimalisaties in call-patronen
- Nieuwe rate-limit info

Document elk update met datum + bron van het inzicht zodat we de evolutie kunnen volgen. Doel: skill blijft altijd de meest actuele single-source-of-truth.

## Status APIs (per 2026-04-19) — ALLEEN POKEWALLET

PokeWallet is **de enige pricing-bron**. Alle andere APIs zijn verwijderd:
- ⚠️ TCGdex API (geen pricing-calls meer) — **MAAR image-URLs in de DB hotlinken naar `assets.tcgdex.net`, en dat bleek 2026-07-04 een single-point-of-failure: volledige TCGdex-storing → ~90% van de kaarten zonder beeld.** Migratieplan: beelden naar PokeWallet (`/images/:id`) + R2. Zie sectie "Weerbaarheid & periode-strategie".
- ❌ pokemontcg.io (verwijderd)
- ❌ tcggo (was niet geactiveerd, weg)
- ❌ PriceCharting (verwijderd, ook variants scrape weg)

## Weerbaarheid & periode-strategie (beslissingen 2026-07-04)

### Budget-beslissing
Dagelijkse **volledige** price-refresh via `/search?q=<set_id>` (~600 calls, 1,2% van Pro-budget)
is akkoord bevonden — ruim binnen budget, mag elke nacht. (De goedkopere `/prices/:setCode`
= ~135 calls blijft een optie voor later, maar mist `pokewalletId`/`rarity` — zie dat endpoint.)

### Beeld-onafhankelijkheid (weg van TCGdex)
- **Kaarten:** `GET /images/:id` (99,9% dekking via `pokewalletId`). **Set-logo's:** `GET /sets/:id/image`.
- Beide vereisen de API-key (401 zonder) → **niet hotlinkbaar**; mirror één keer naar **R2** (high+low) of proxy via eigen backend-route. Placeholder-fallback voor de ~21 kaarten zonder `pokewalletId`.

### Periode-strategie voor de kaart-detail grafiek — KRITISCHE REGEL
Gewenste tabs: **7 / 14 / 30 / 60 / 120 / 365 dagen**.
- **Deltas + grafieklijn ALTIJD uit onze eigen `CardPriceHistory`-snapshots** (dagelijkse snapshot
  van de **gefilterde Marktprijs**), via `findHistoricPrice(history, daysAgo)` per venster.
- **NOOIT PokeWallet's rauwe `change_7d/…/change_120d` gebruiken voor de getoonde delta.** Die zijn
  op ONGEFILTERDE CM/TP-data → herintroduceren precies de absurde sprongen die onze
  Marktprijs-formule (excludeHighSpike + TP-cross-check + snapshot-anchor) juist wegfiltert. De
  regel "een prijsverschuiving moet altijd een menselijke beweging blijven" blijft leidend; die
  leeft in de gefilterde snapshot, niet in de PokeWallet-history.
- **De periodes kosten GEEN extra API-calls** — ze lezen bestaande snapshots. De dagelijkse
  price-cron is de enige feeder: die schrijft elke nacht de gefilterde snapshot weg (`getMarktprijs`
  / `getMarktprijsReverseHolo`, vandaag uitgesloten om feedback-loop te vermijden). Coupling bestaat
  dus al; er hoeft niets aan de cron te veranderen behalve blijven draaien.
- ⚠️ **History-diepte-caveat (live DB, gemeten 2026-07-04):** snapshots lopen pas vanaf **2026-06-04**
  (~30 distinct dagen). Dus **60d wordt gevuld ~2026-08-03, 120d ~2026-10-02, 365d ~2027-06-04**;
  tot dan tonen die vensters een kortere lijn + "—"-delta (net als PokeWallet's eigen "null tot
  genoeg snapshots"). Diepte groeit vanzelf met de dagelijkse cron. **Niet** seeden met PokeWallet's
  rauwe history om het gat te vullen — dat vervuilt de gefilterde reeks met ongecorrigeerde punten.

### Kan TCGdex volledig weg? (status 2026-07-04)
PokeWallet **dekt**: kaart-beelden, set-logo's, prijzen, kaartlijst voor nieuwe sets (`/search`|`/sets`),
set-meta (release_date/card_count). PokeWallet **dekt NIET** (blijft TCGdex of alternatief vergen):
1. **Gameplay-richness** — `abilities`, `evolveFrom`, `dexId` (Pokédex-nr), `regulationMark`,
   `legal` (standard/expanded). PokeWallet `card_info` heeft alleen attacks/weakness/resistance/
   retreat/hp/stage/card_text. → gameplay-blok op de kaartpagina verliest velden.
2. **Set-symbolen** (`symbolUrl`) — PokeWallet serveert alleen logo's.
3. **Prijs-fallback** voor de ~28 kaarten die PokeWallet niet kan prijzen (`backfillTcgdexPricing`).
4. **Card.id-schema** — alle ~20k cards zijn gekeyd op TCGdex-style ids ("base1-4"); `populate-cards`
   maakt nieuwe-set-rows met de TCGdex-id. PokeWallet loslaten vergt een id-strategie voor nieuwe sets.
- **Type-icoons zijn GÉÉN TCGdex-dep** — al self-hosted onder `public/images/sets/types/*.png`.
- **Verdict:** voor images+prijzen+sets kun je TCGdex-onafhankelijk worden (lost de storings-risico op);
  "letterlijk alles" is het (nog) niet — punt 1 is een echte feature-downgrade tenzij de PokeWallet-
  subset volstaat. Productbeslissing voor de gebruiker.

## Marktprijs-formule (4 lagen, laatst uitgebreid 2026-04-29)

`src/lib/display-price.ts` bevat **`getMarktprijs()`** en **`getMarktprijsReverseHolo()`** — outlier-bestendige prijsberekening met 4 lagen verdediging.

### Waarom geen raw `priceAvg` tonen
PokeWallet's `cardmarket.avg` kan vervuild raken door:
1. **PSA10/graded verkopen** in dezelfde idProduct
2. **Damaged listings** als NM gelabeld
3. **idProduct-collisions** (bv. Pawniard BB #142 deelde idProduct met andere variant → CM avg €14,31 vs werkelijk ~€5)
4. **Volledig verkeerde product-mapping** (bv. 151 Squirtle Common toont CM €160 → wijst naar Pokemon Center jumbo, `cardmarket_id=null` in pokewallet response)

### De 4-laags formule (normal):
```ts
function getMarktprijs(card) {
  // 1. excludeHighSpike op rolling-avgs: drop max als > median × 1.5
  const inputs = excludeHighSpike([priceAvg, priceAvg7, priceTrend].filter(Boolean));
  let prijs = mean(inputs);

  // 2. TCGPlayer cross-check (rariteit-aware tier!)
  const tpEur = (priceTcgplayerHolofoilMarket ?? priceTcgplayerNormalMarket) * 0.92;
  if (tpEur) {
    if (prijs > tpEur * 5) prijs = tpEur * euTierAdjustment(tpEur, card.rarity);  // EXTREME → trust TP
    else if (tpEur * 1.5 < prijs) prijs = (prijs + tpEur) / 2;                    // MILD → blend
  }

  // 3. Snapshot-anchor (NIEUW 2026-04-29): als ≥5 daily snapshots
  //    beschikbaar EXCL. vandaag, en prijs > snapshot_median × 2,
  //    klamp naar median × 1.5. Vangt kortdurende spikes op.
  if (card.recentSnapshots && median(card.recentSnapshots) != null) {
    const m = median(card.recentSnapshots);
    if (prijs > m * 2) prijs = m * 1.5;
  }

  return Math.round(prijs * 100) / 100;
}
```

**Snapshot-anchor design notes:**
- Klamp naar median × 1.5, NIET naar median zelf — release-week hype mag tot 50%/wk doorkomen, alleen 200%+ spikes worden gedempt.
- Geen symmetrische crash-clamp — een plotse daling is meestal een echte correctie, niet een glitch.
- Snapshots zijn EXCL. vandaag (sync schrijft vandaag's snapshot weg via dezelfde `getMarktprijs()` → feedback-loop voorkomen door vandaag uit te sluiten).
- Voor inherently-foil cards: gebruik `recentReverseSnapshots` als anchor (sync stopt de gefilterde holo-prijs in `priceReverse`-kolom via `getMarktprijsReverseHolo`).

### EU-tier adjustment (cruciaal — RARITEIT-AWARE!)

TCGPlayer (US) heeft hoge minimum-prijzen (commons zelden onder $0,18). CardMarket EU heeft bulk-sellers die commons voor €0,02-0,10 verkopen. **Maar alleen voor Common/Uncommon!** Een Double Rare die toevallig €0,75 waard is, circuleert niet in bulk-bins en hoort dus geen 70%-discount te krijgen.

```ts
const COMMON_TIER_RARITIES = new Set(["common", "uncommon"]);

function euTierAdjustmentCommon(tpEur) {       // voor Common/Uncommon
  if (tpEur < 1) return 0.3;                   // commons: EU bulk veel goedkoper
  if (tpEur < 5) return 0.7;                   // mid-low: nog steeds discount
  if (tpEur < 20) return 0.95;
  return 1.1;
}

function euTierAdjustmentRare(tpEur) {         // voor Rare/Holo/Ultra/Double/IR/SIR/etc
  if (tpEur < 1) return 0.8;                   // rares: kleine discount, geen bulk-prijzen
  if (tpEur < 5) return 0.9;
  if (tpEur < 20) return 1.0;
  return 1.1;
}

function euTierAdjustment(tpEur, rarity) {
  return COMMON_TIER_RARITIES.has(rarity?.toLowerCase())
    ? euTierAdjustmentCommon(tpEur)
    : euTierAdjustmentRare(tpEur);
}
// REVERSE HOLO gebruikt dezelfde curve als rare-tier (RH circuleert niet in bulk).
const euTierAdjustmentReverseHolo = euTierAdjustmentRare;
```

**Empirische validatie:**
- Pikachu 151 Common RH €0,38 vs TP Reverse $0,52 (€0,48) → ratio 0,79 ≈ tier 0,8 ✓
- Chien-Pao ex #061 Paldea Evolved (Double Rare): CM €100,50 vervuild, low €3,99, TP $0,92.
  Common-tier zou €0,25 geven (te laag), rare-tier geeft €0,68 ≈ echte €0,75 ✓

**Rariteit MOET** worden meegegeven via `card.rarity`. `getCardPricing()` en `cardToPricingSnapshot()` in `card-helpers.ts` selecteren `rarity` automatisch uit de DB. Als nieuwe call-sites worden toegevoegd, vergeet niet `rarity` in de Prisma `select` op te nemen.

### Reverse Holo special: TCGPlayer-fallback

Pokewallet's CardMarket-RH faalt vaak voor cards met idProduct-collisions (bv. 151 Bulbasaur/Charmander/Squirtle hebben `priceReverseAvg=null` maar wel `priceTcgplayerReverseMarket`). `getMarktprijsReverseHolo` valt automatisch terug op TP Reverse × `euTierAdjustmentReverseHolo`.

### Resultaten van de formule (validatie-cards):
| kaart | raw priceAvg | Marktprijs | RH Marktprijs |
|---|---|---|---|
| 151 Bulbasaur Common | €59 (corrupt) | **€0,07** ✅ | **€0,22** ✅ |
| 151 Squirtle Common | €160 (corrupt) | **€0,08** ✅ | **€0,30** ✅ |
| 151 Pikachu Common | €0,10 | €0,11 | €0,38 (CM-data correct) |
| BB Klink #139 IR | €4,52 | **€4,52** | – |
| BB Pawniard #142 IR | €14,31 (spike) | **€6,57** ✅ | – |
| 151 Bulbasaur IR | €75 | €75 (no fallback) | – |
| PAL Chien-Pao #061 DR | €100,50 (corrupt) | **€0,68** ✅ (was €0,25 met common-tier) | – |

### Belangrijke regels bij wijzigingen
- **Geen TCGPlayer prijs expliciet tonen op de UI** — alleen onze Marktprijs (afgesproken met user 2026-04-19)
- **Manuele overrides** via `priceOverrideAvg` blijven leidend (niet door Marktprijs overschreven)
- **Display in UI**: `cardToPricingSnapshot()` in `card-helpers.ts` returnt `avg = getMarktprijs(card)`. Auction/listing detail pages krijgen automatisch de Marktprijs via `getCardPricing(tcgdexId)`.

## % stijging/daling — apples-to-apples REGEL (toegevoegd 2026-04-29)

**Gevaarlijke valkuil:** `(getMarktprijs - priceAvg7) / priceAvg7` is FOUT. Marktprijs is gefilterd, priceAvg7 is rauw — op cards waar het filter actief is geeft dat fake -50% drops zonder echte marktverandering.

Voorbeeld Pawniard BB #142: raw priceAvg=€14,31, raw priceAvg7=€14,31, Marktprijs=€6,57 (TP-blend) → naïeve delta = -54% terwijl er niets gebeurd is.

**Correct (in `display-price.ts`):**
- `computeWeeklyDeltaPct(card)` / `computeMonthlyDeltaPct(card)` voor normal
- `computeReverseWeeklyDeltaPct(card)` / `computeReverseMonthlyDeltaPct(card)` voor RH
- Voorkeur: snapshot uit `CardPriceHistory` van ~7d/30d geleden (apples-to-apples op gefilterde Marktprijs, ±2 dagen tolerantie)
- Fallback: raw priceAvg vs priceAvg7 wanneer geen snapshot beschikbaar (apples-to-apples op rauwe data, minder accuraat maar niet kapot)

`findHistoricPrice(history, daysAgo)` is geëxporteerd voor custom call-sites zoals inherently-foil branches die hun eigen ad-hoc current Marktprijs hebben.

**Top 10 stijgers/dalers** (`/kaarten` overview): batch-query `CardPriceHistory` voor ~9 dagen, build `Map<cardId, SnapshotPoint[]>` en geef door aan computeWeeklyDeltaPct. Cards zonder ≥5d-oud snapshot vallen terug op raw fallback met striktere 5%-drempel (i.p.v. 3%).

## Prijs-gat opgelost: 2426 → 42 prijsloze kaarten (2026-06-16)

Grote sweep om álle kaarten een prijs te geven. Van 2426 prijsloze kaarten (12%)
naar 42 (0,2%). Vijf root-causes gevonden + opgelost (allemaal in `src/lib/pokewallet/`):

### 1. `/search?q=<setId>` is een FUZZY query, geen strikte set-filter
Voor **lage/korte set_ids** matcht search óók kaarten uit ándere sets waarvan het
card_number dezelfde cijfers bevat (bv. `q=2328` geeft "9/214"-rijen uit losse
sets; `q=-16` geeft Chandelure uit set 23627). Grote 5-cijferige ids (24325 BB)
zijn ongevoelig. **Fix:** `fetchAllPagesForSet` filtert nu op
`card_info.set_id === setId` (pollution-filter in `client.ts`).

### 2. Negatieve set_ids = CardMarket-only → NIET via /search ophalen
Negatieve set_ids (`-186` UNM, `-113` LOT) zijn de **CardMarket-EUR**-records
(mét reverse-holo!). Hun `/search` is structureel vervuild. **Fix:** `sync.ts`
routeert negatieve sets nu altijd via `fetchSetViaCardLookup` (`/sets/{id}` +
`/cards/{id}`) → schone CM-data. Kost N+1 calls maar geeft EU-native prijzen.

### 3. Sommige Engelse sets zijn GESPLITST: positief=TP-only, negatief=CM-only
PokeWallet heeft voor SM11/SM12 e.d. een positieve "SM - Unified Minds" (2464,
**alleen TCGPlayer**) én een negatieve "Unified Minds" (-186, **alleen CardMarket**).
Per set de id met beste **CardMarket-dekking** kiezen (wij zijn EU). Geverifieerd
2026-06-16: SM8/9/10/11/12 → negatief (-113/-173/-185/-186/-16); SM6/SM7/XY9
(Forbidden Light/Celestial Storm/BREAKpoint) → positief (2209/2278/1701, die
hebben wél volledige CM+RH). Black & White → 1400 (was JAP 23893). Zie
`MANUAL_SET_MAPPING`. Tip: vergelijk CM-dekking met een snelle steekproef vóór je
een set mapt — niet aannemen dat positief=goed.

### 4. WotC TP-subtypes "Unlimited" / "1st Edition" werden genegeerd
Oude sets (Gym/Neo/Base) hebben GEEN CardMarket en hun TCGPlayer-prijzen staan
onder `sub_type_name` "Unlimited" / "1st Edition" / "… Holofoil" — niet
"Normal"/"Holofoil". `mapPokewalletPricing` keek alleen naar de moderne namen →
~600 vintage-kaarten kregen nooit een prijs. **Fix:** `pickTpAny` met fallback
`["Normal","Unlimited","1st Edition"]` resp. `["Holofoil","Unlimited Holofoil",
"1st Edition Holofoil"]`. **Unlimited = representatieve baseline** (goedkoper, veel
meer verhandeld); 1st Edition is fallback.

### 5. Dubbel card_number met LEEG prijs-record → matcher pakte de lege
Een set kan twee records met hetzelfde nummer hebben (bv. twee "Ninetales 16" in
Team Up: één met `avg=null`, één met `avg=1.08`), beide met niet-lege
`prices`-array. De oude matcher checkte alleen `prices.length > 0` → koos soms de
lege. **Fix:** `hasCmValue`/`hasTpValue`-helpers in `sync.ts` die op een ECHTE
waarde (`avg`/`trend`/`low` resp. `market_price` ≠ null) checken; matcher
prefereert die. Geldt voor beide matchers (hoofdset + gallery).

### Bonus-fixes
- **`normalizeCardNumber`** strip nu ook zero-padding ná een letter-prefix:
  DB "BW04" vs PW "BW004" → beide "BW4" (promo-sets).
- **`fetchSetViaCardLookup`** doet 1 retry per `/cards`-lookup (transiënte 8s
  timeouts lieten anders losse kaarten permanent prijsloos).
- **Gallery-subsets** uitgebreid: Shiny Vault (`swsh4.5`→SV/2781), Radiant
  Collection (`g1`→RC/1729, `bw11`→RC/1465).
- **Celebrations: Classic Collection** ("107A"-suffix) matcht niet op nummer maar
  op NAAM tegen PW-set 2931 (eenmalig via `scripts/pw-celebrations-cc.ts`; deze
  kaarten verversen niet via de cron — aparte freshness-follow-up).

### TCGdex CardMarket-fallback voor wat PokeWallet niet kan prijzen (42 → 28)
`src/lib/pokewallet/tcgdex-pricing.ts` `backfillTcgdexPricing()` vult kaarten
zonder enig PW-prijssignaal met TCGdex' CardMarket-prijs. **Veilig want match op
de EXACTE kaart-id** (onze `Card.id` ÍS de TCGdex-id, bv. "dp7-SH1") — geen
naam-zoektocht, dus geen verkeerde-set/variant-risico. TCGdex' `pricing.cardmarket`
heeft `{avg,low,trend,avg7,avg30}` (+ `-holo`-suffix = reverse-holo). Draait als
**stap 3 NA de PW-sync** (in beide cron-paden: route + CRON_JOBS) zodat een lege
PW-prijs deze niet overschrijft. Prijsde o.a. Stormfront SH1/SH2, 7 basis-energie,
5 XY-promo's (Champions Festival €420 ✓).
- **Anti-contaminatie-guard**: basis-energie (Grass/Fire/…/Metal Energy) boven €3
  wordt geweigerd — CardMarket-idProduct-collision toont 'm soms €8-12 (consistent
  over alle tijdvensters, maar 100× de siblings, geen TP-cross-check). Een energy
  is eerder €0,06 dan €12.

### Resterende 28 prijsloos = geen bron in PokeWallet ÉN TCGdex (NIET force-matchen!)
Een naam-search vindt vaak een gelijknamige kaart uit een ANDERE set → verkeerde
prijs. Bewust NIET toegepast (correctheid > dekking). De echte staart (handmatig):
- **League/staff-promo's** (BW/XY/Nintendo/DP/HGSS Black Star, SVP): Tropical Wind/
  Beach/Tidal Wave, Champions Festival, Beginning Door — lage liquiditeit, geen
  CardMarket-listing in PW noch TCGdex.
- **Sun & Moon Psychic/Metal Energy**: enige TCGdex-bron is vervuild (€8/€12) →
  bewust leeg gelaten.

### Herbruikbare tooling (`scripts/`)
`pw-price-gap-audit.ts` (telt prijsloze kaarten per set/rariteit),
`pw-tail.ts` (lijst exacte resterende kaarten), `pw-apply-remap.ts` (past
set-remappings toe, conflict-safe), `pw-sync-gaps.ts` (synct alle sets met gaten),
`pw-test-sync.ts` (sync per set met before/after-dekking),
`pw-celebrations-cc.ts` (naam-match CC). Draai met
`DATABASE_URL="libsql://cardscenter-cardscenter.aws-eu-west-1.turso.io"` voor prod.

## Wijzigingen december 2026 (2026-12-08)

- **Negatieve set-ids van SM8 t/m SM12 bestaan niet meer** (verdwenen rond 9 oktober). De positieve ids hebben nu ook CardMarket-data: sm8=2328, sm9=2377, sm10=2420, sm11=2464, sm12=2534. `set-mapping.ts` herkoppelt een set waarvan het id weg is vanzelf als de handmatige lijst een bestaand id heeft.
- **Herdruksets (Classic Collection)**: PokeWallet gebruikt het gedrukte nummer (4/102), TCGdex telt 001 t/m 030 (`30th-c`) of `4A` (`cel25`). Nooit op nummer koppelen: 30th-c-004 (Genesect) zou Charizard 4/102 worden. Tabel + naamcontrole in `reprint-sets.ts`, sync via `syncReprints`.
- Heet een nieuwe set bij TCGdex anders dan bij PokeWallet, dan blijft hij leeg (0 kaarten). Controle: sets met 0 kaarten en een recente datum. Oplossing: regel in `TCGDEX_SET_ALIASES`.

## Set-mapping valkuilen (LET OP!)

### Engelse vs Japanse versies
PokeWallet heeft vaak meerdere set_ids per Pokémon-set: één voor JPN, één voor ENG. `lang=eng` filter is nodig. Onze MANUAL_SET_MAPPING is verkeerd geweest voor:
- 151 (sv03.5): mocht NIET 23599 (= JAP "SV2a: Pokemon Card 151"), MOET 23237 (ENG "SV: Scarlet & Violet 151")
- White Flare (sv10.5w): mocht NIET 24350 (= JAP), MOET 24326 (ENG "SV: White Flare")

### Era-base-sets en "X & Y" naming
Onze normalize-regex strippt `^SV1:` of `^SM03:` prefixes maar geen `&`/`-` patronen. Sets als "Sun & Moon" (db) en "SM Base Set" (pw) matchen daarom niet automatisch — handmatig mappen via MANUAL_SET_MAPPING. Geverifieerde mappings (2026-04-19): sm1→1863, sm2→1919, sm3→1957, sm4→2071, sm5→2178, sv01→22873, swsh1→2585, xy1→1387, dp1→1430, swsh10.5→3064, np→1423, hgssp→1453, ru1→1433, swshp→2545, xyp→1451, McD-collecties (2014-2024) zie set-mapping.ts.

**Symptoom:** alle commons in een set tonen onverklaarbaar €1-15 i.p.v. €0,02-0,30. **Oorzaak:** verkeerde JPN-mapping. **Check:** `pokewalletSetCode` veld op de set — als 't iets als `SV2a` of `SV11W` is = Japans, fout.

### Cards-first preference
Onze DB heeft **duplicate set-records** (legacy + nieuwe seeding met dezelfde naam). Order DB sets **`{ cards: { _count: "desc" }}`** in mapping-script zodat sets met cards eerste claim krijgen op een pokewalletId. Anders blijven de echte sets unmapped.

### Mapping-strategie in code
```ts
// 1. Manual override (in MANUAL_SET_MAPPING)
// 2. Naam-match (genormaliseerd, prefer lang=eng)
// 3. Set-code match
// Skip duplicates: track usedPwIds set
```

### normalizeName regex (cruciaal!)
```ts
.replace(/^[a-z]+\d*[a-z]?[:_]\s*(pokemon\s+card\s+)?/i, "")
```
Strip prefix patterns als "SV1:", "SWSH9_", "SV:", "ME:", "SV2a_ Pokemon Card ".
**Digits zijn OPTIONEEL** — pokewallet gebruikt "SV:" voor sub-sets zoals Paldean Fates.

## Sync-robustness (sync.ts)

### Unique-constraint op pokewalletId
2 DB-cards kunnen dezelfde pokewallet card claimen (bv. door duplicate set-rows of name-collisions). **Fix:** check `claimedPwIds` set vóór update, **skip pokewalletId-update als al geclaimd** maar pas wel de pricing toe (zelfde CM-product = zelfde pricing).

```ts
const pwIdAlreadyClaimed = claimedPwIds.has(pw.id);
prisma.card.update({
  data: pwIdAlreadyClaimed ? pricing : { pokewalletId: pw.id, ...pricing },
})
```

### SQLite lock-contention
Met >5 sets sequentieel én **dev-server live** kan SQLite locked raken (`SQLITE_BUSY` of libsql `SocketTimeout` / `P1008`). **Fix in twee lagen:**

1. Batched transactions van 25 in `prisma.$transaction([])`, combineer card.update + cardPriceHistory.upsert in één transactie.
2. `withRetry()` wrapper rond elke DB-call (vind in `src/lib/pokewallet/sync.ts`): exponential backoff 250ms → 4s, max 6 pogingen, alleen bij lock-errors.

**Belangrijk:** PrismaPromise objecten kunnen NIET hergebruikt worden binnen een retry. Sla daarom *raw data* op (geen pre-built queries) en bouw queries opnieuw binnen elke retry-callback.

```ts
// FOUT — failt na eerste timeout
const ops = data.map(d => prisma.card.update({...}));
await withRetry(() => prisma.$transaction(ops));

// GOED — bouwt queries elke poging opnieuw
await withRetry(() => prisma.$transaction(
  data.map(d => prisma.card.update({...}))
));
```

### Brand-new sets fallback
PokeWallet's `/search?q=<set_id>` geeft **0 results voor brand-nieuwe sets** (search-index loopt 1-3 weken achter, bv. Perfect Order me03 op release-week). **Fix:** `fetchSetViaCardLookup()` in client.ts gebruikt `/sets/{id}` om card-IDs op te halen, dan `/cards/{id}` per kaart voor pricing. Kost N+1 calls i.p.v. 1, maar werkt voor freshly-released sets.

### Nieuwe set → kaarten aanmaken (KRITISCHE valkuil, 2026-06-13)
**`sync.ts` doet UITSLUITEND `card.update`, nooit `card.create`.** Het matcht PokeWallet-kaarten tegen *bestaande* DB-Card-rijen. `discoverAndCreateNewSets()` (set-mapping.ts) maakt voor een nieuwe PW-set wél een **lege `CardSet`-shell** aan (pokewalletSetId gezet, 0 cards), maar niets maakte ooit de Card-rijen → de set bleef eeuwig leeg en kreeg dus nooit prijzen (price-sync filtert op `cards: { some: {} }`).

**Oplossing (de ontbrekende schakel):** `src/lib/pokewallet/populate-cards.ts`:
- **Bron voor de kaartlijst = TCGdex** (gratis, keyless): `src/lib/tcgdex/client.ts` haalt `/sets/{id}` (briefs: id/localId/name/image) + `/cards/{id}` (rarity/variants/hp/types/gameplay). Afbeeldingen komen sowieso van de TCGdex-CDN. **Pricing blijft 100% PokeWallet** — TCGdex wordt nooit voor prijzen gebruikt.
- `resolveTcgdexSetId(name)` matcht de PW-set-naam tegen de TCGdex set-catalogus (genormaliseerd). `populateSetCards(cardSetId)` maakt de Card-rijen (idempotent op Card.id = TCGdex-id) en backfillt set-meta (tcgdexSetId, logo/symbool, **ISO releaseDate**, official cardCount).
- `populateEmptyMappedSets()` draait in de daily cron **tussen catalog-sync en price-sync** (`cron-jobs.ts` Stap 1b). Skipt legacy-shells via een `MIN_AUTO_POPULATE_YEAR = 2024`-gate (anders dagelijkse fruitloze retries op W Promotional 1999 / Jumbo 2000 / Radiant Collection 2013 die op TCGdex geen kaartlijst hebben). Cap `MAX_SETS_PER_RUN = 8`.
- **End-to-end automatisch:** nieuwe set → discover maakt shell → populate maakt kaarten → price-sync prijst, alles in één daily run, géén handmatige stap.

**Reverse-holo op verse sets:** TCGdex zet `variants.reverse: false` op een net-uitgebrachte set (flags nog niet ingevuld). Géén probleem — `hasReverseHoloSignal()` (buyback-pricing.ts) vertrouwt op **moderne** sets (releaseDate ≥ `MODERN_SET_CUTOFF` "2024-01-01") een sterk CardMarket-holo-prijssignaal. Daarom moet `releaseDate` op de set **ISO** zijn (populate zet 'm goed); de informele PW-string ("22nd May, 2026") die discover wegschrijft is fragiel voor de string-vergelijking.

**Handmatig importeren:** `npx tsx scripts/pw-import-set.ts "<naam|tcgdexId|pwId>"` → populate + price-sync in één keer. Bv. Chaos Rising (me04 / 24655): 122 kaarten, 76 met reverse-holo (de base commons/uncommons).

## DB-state check commands

```ts
// Hoeveel cards hebben PokeWallet pricing?
const stats = await prisma.card.count({ where: { pokewalletId: { not: null }}});

// Welke cards in mapped sets ontbreken pwId? (matching-issues)
await prisma.card.findMany({
  where: { pokewalletId: null, cardSet: { pokewalletSetId: { not: null }}},
  select: { id: true, name: true, localId: true }
});

// Top sets met meeste unmatched cards (voor debugging)
SELECT cs.name, COUNT(*) as unmatched
FROM Card c JOIN CardSet cs ON c.cardSetId = cs.id
WHERE c.pokewalletId IS NULL AND cs.pokewalletSetId IS NOT NULL
GROUP BY cs.id ORDER BY unmatched DESC LIMIT 10;
```

## Cron-automation

De in-process `src/lib/pokewallet-scheduler.ts` draait de sync dagelijks om 03:00 UTC (geboot in `src/instrumentation.ts`); `/api/cron/sync-pokewallet` blijft als "Run nu"/safety-net. Na elke deploy draait de sync zelfstandig elke nacht. Volledige refresh duurt ~4 minuten (135 sets × ~1.7s).

**Budget-vuistregels (geverifieerd 2026-04-19):**
- Hele DB refresh via `/search?q=<set_id>&limit=100`: ~600 calls (1,2% budget) — BB had 4 calls voor 342 cards
- ⚠️ NIET via `/sets/:setCode` — dat endpoint geeft GEEN prices terug (lege arrays)
- On-demand single via `/cards/{id}`: 1 per page-view — verwaarloosbaar
- Met deze budgetten kan elke 4 uur een volle refresh (3.600 calls/dag, 7,2% budget)

## Endpoints

### Hoofd-endpoints (free tier, dagelijks gebruik)

#### `GET /sets`
Lijst alle Pokémon-sets — eenmalig + 1×/week om mapping te updaten.

```bash
curl -H "X-API-Key: $KEY" "https://api.pokewallet.io/sets"
```

**Response:** `{ success: true, data: [...], total: 150 }`. Per set: `name`, `set_code` (string|null), `set_id` (numeric string), `card_count`, `language`, `release_date`.

**Belangrijk:** `set_code` kan `null` zijn voor promos. `set_id` is altijd uniek en stabiel — gebruik die als canonical join key.

#### `GET /sets/:setCode`
Set details + paginated cards — **METADATA ONLY**, geen prices.

```bash
curl -H "X-API-Key: $KEY" "https://api.pokewallet.io/sets/24325?limit=200&page=1"
```

**⚠️ KRITISCHE VALKUIL (geverifieerd 2026-04-19):** dit endpoint geeft `tcgplayer.prices: []` en `cardmarket.prices: []` voor ALLE cards. Alleen `card_info`, IDs en URLs zijn gevuld. **NIET geschikt voor bulk-pricing-refresh.** Wel handig voor: card-mapping (pk_xxx ID → onze Card.id), card_info refresh, of nieuwe-kaarten detectie.

**Parameters:**
- `setCode` (path): set_code óf numeric set_id (set_id altijd preferred — geen disambiguation nodig)
- `page` (default 1), `limit` (default 50, **max 200**)
- `language` (alleen nodig bij set_code-conflicten)

**Response:** `{ success: true, set: {...}, cards: [...] }`. Pricing arrays altijd leeg.

**Disambiguation:** bij set_code-conflicten retourneert hij `disambiguation: true` met `matches[]`. Wij gebruiken altijd set_id om dit te vermijden.

#### `GET /search?q=<set_id>&limit=100` ⭐ HOOFD-ENDPOINT VOOR BULK PRICING
**Dit is de échte bulk-endpoint** — search met set_id als query geeft alle cards van die set MET volledige pricing.

```bash
curl -H "X-API-Key: $KEY" "https://api.pokewallet.io/search?q=24325&limit=100&page=1"
```

**Verified gedrag (2026-04-19, BB test):**
- `q=24325` filtert alle Black Bolt cards (set_id 24325)
- 100% van returned cards heeft `cardmarket.prices` + `tcgplayer.prices` gevuld
- Returned 342 cards voor BB (vs 188 in `/sets`-endpoint — search inclusief variants/sealed/extra products)
- Pagination: 4 calls (limit max 100) voor hele BB

**Per-set call-budget vuistregel:** `Math.ceil(total_cards / 100)` calls per set. Voor 150 sets ≈ 600 calls per full DB refresh (1.2% van Pro tier).

#### `GET /prices/:setCode` 🆕 PRO — goedkoopste bulk-pricing (geverifieerd 2026-07-04)
Platte lijst van prijzen voor élke kaart in een set, **één rij per (card_number, variant)**, in
**één enkele call** (geen paginatie — `/prices/23237` gaf 361 rijen in 1 request). Zit in onze
Pro-tier (200, geen trial nodig). Response **15 min gecached**.

```bash
curl -H "X-API-Key: $KEY" "https://api.pokewallet.io/prices/23237"          # beide bronnen
curl -H "X-API-Key: $KEY" "https://api.pokewallet.io/prices/MEW?source=cm"  # alleen CardMarket
```

- `:setCode` = set_code (`MEW`, case-insensitive) **of** numeric group_id (`23237`, `-188`). **Gebruik altijd de numeric group_id** — een set_code kan een **300 disambiguation** geven (meerdere talen); numeric id niet.
- `source`: `tcg` | `cm` | weglaten voor beide. `source=tcg` op een CM-only set (group_id < 0) → **404**.
- **Rij-shape:** `{ card_number, name, variant, tcgplayer, cardmarket }`. `variant` ∈ `"Normal" | "Holofoil" | "Reverse Holofoil"`. **Reverse Holofoil-rijen bevatten wél CardMarket-data** (geverifieerd: Bulbasaur 151 RH → cm.avg 0.34) — schoner dan `/search` waar RH onder `cardmarket.prices[].variant_type="holo"` verstopt zit.
- ⚠️ **BELANGRIJKE BEPERKING — geen `id`, geen `rarity`, geen `set_id` per rij.** Daarom **geen volwaardige vervanger van `/search`** voor onze sync:
  - We hebben `pokewalletId` nodig (voor `claimedPwIds`-matching én het `/images/:id`-endpoint). Die staat NIET in `/prices`.
  - Onze Marktprijs-formule is **rariteit-aware** (`euTierAdjustment`); rarity staat NIET in `/prices` (komt wel uit onze eigen `Card.rarity`, dus voor een *daily price-refresh* niet blokkerend).
- **Waar het wél voor deugt:** een goedkopere **daily price-refresh** van sets waarvan de kaarten al een `pokewalletId` + `rarity` in onze DB hebben (match op `card_number` + `variant`). Budget: **~135 calls** voor de hele DB (1 per set) i.p.v. ~600 via `/search` — ~4,5× minder. Voor **initiële mapping / nieuwe kaarten / id-toewijzing** blijft `/search` (of `/cards/:id`) nodig omdat alleen die de `pk_xxx`-id + rarity leveren. Overweging voor later; nu nog niet geïntegreerd.

#### `GET /cards/:id`
Single card lookup — voor on-demand refresh of als gebruiker een specifieke kaart bekijkt.

```bash
curl -H "X-API-Key: $KEY" "https://api.pokewallet.io/cards/pk_xxx"
```

**Parameters:**
- `id` (path): pokewallet card ID. Twee formaten:
  - **TCG cards**: `pk_<hash>` (met prefix)
  - **CardMarket-only**: pure hex hash (zonder prefix)
- `set_code` (optional, query): voor disambiguation

#### `GET /search`
Naam/code/nummer search — voor zoek-functionaliteit op de site, NIET voor bulk-sync.

```bash
curl -H "X-API-Key: $KEY" "https://api.pokewallet.io/search?q=Klink&limit=100"
```

**Parameters:**
- `q` (required): meerdere formaten:
  - Card name: `charizard ex`
  - Set code: `SV2a`
  - Card number: `148` of `148/165`
  - **Precise lookup**: `<set_id> <card_number>` — bv. `q=24541 148`
- `page` (default 1)
- `limit` (default 20, **max 100**) — let op: lager dan /sets endpoint

### PRO endpoints (in onze tier inbegrepen)

#### `GET /cards/:id/price-history` 🆕 v1.3.0 (2026-04-29)
Volledige TCGPlayer + CardMarket time-series met pre-computed % change fields. Pro-only.

```bash
curl -H "X-API-Key: $KEY" "https://api.pokewallet.io/cards/pk_xxx/price-history"
```

**⚠️ SHAPE GEWIJZIGD sinds april — geverifieerd live 2026-07-04.** De oude platte
`tcgplayer.history.*`-vorm bestaat niet meer. Nu **genest per variant**, `current` is een
object, en `change_*` zijn **strings** (`"+3.4%"`), niet getallen. Ook 60d/120d toegevoegd.

**Actuele response shape (geverifieerd):**
```jsonc
{
  "id": "pk_xxx",
  "card_name": "Klink",
  "tcgplayer": {
    "variants": {                          // keys: "Normal" | "Holofoil" | "Reverse Holofoil"
      "Holofoil": {
        "current": { "market": 9.23, "low": 8.85, "mid": 13.1, "high": 62.74, "direct_low": null },
        "price_7d": 8.93, "price_14d": 6.34, "price_30d": 6.47, "price_60d": 5.84, "price_120d": null,
        "change_7d": "+3.4%", "change_14d": "+45.6%", "change_30d": "+42.7%",
        "change_60d": "+58.0%", "change_120d": null,
        "last_updated": "2026-07-04T07:38:01.216224"
      }
    }
  },
  "cardmarket": {
    "variants": {                          // keys: "normal" | "holo" (= REVERSE HOLO!)
      "normal": {
        "current": { "avg": 6.25, "low": 2.9, "trend": 6.47 },
        "avg_1d": 6, "avg_7d": 6, "avg_30d": 5.99,
        "price_7d": 5.59, "price_14d": 5.59, "price_30d": 5.17, "price_60d": 4.82, "price_120d": null,
        "change_7d": "+11.8%", "change_14d": "...", /* ... */ "last_updated": "..."
      }
    }
  }
}
```

**Important:**
- `change_*` zijn **percentage-STRINGS** (`"+3.4%"`). Parse met `parseFloat(s)` als je een getal wilt. `price_*`/`avg_*`/`current.*` zijn wél getallen.
- `price_30d`/`price_60d`/`price_120d` (en hun `change_`) zijn **null tot genoeg wekelijkse snapshots** zijn opgebouwd — altijd null-checken. `price_7d` beschikbaar vanaf 16-04-2026.
- Variant-keys verschillen per bron: TCGPlayer `"Normal"/"Holofoil"/"Reverse Holofoil"` (Title-Case), CardMarket `"normal"/"holo"` (waar **`holo` = reverse holo**, zoals overal in deze API).
- 1 call per fetch — on-demand (detail-pagina charts), NIET bulk-sync. Voor ~20k cards = ~20k calls = ~17% van Pro budget/dag.
- Onze `CardPriceHistory` snapshot-tabel blijft primaire bron voor delta-berekening (werkt op de gefilterde Marktprijs); pokewallet's history is rauwe CM/TP zonder onze outlier-correctie.
- ⚠️ **`getCardPriceHistory(pokewalletId)` in `client.ts` + het type in `types.ts` zijn STALE** (nog de oude platte shape). **Momenteel nergens aangeroepen** → geen productie-breuk, maar herschrijf ze naar bovenstaande genest-per-variant shape vóór je dit endpoint ooit integreert.

#### `GET /analytics/top-cards` 🆕 v1.3.0 (2026-04-29)
Top N cards globally door price of growth. Pro-only.

```bash
curl -H "X-API-Key: $KEY" "https://api.pokewallet.io/analytics/top-cards?metric=growth&source=cm&limit=20"
```

**Parameters:**
- `metric=price` (default) of `metric=growth` (7-day delta)
- `source=tcg` of `source=cm`
- `limit=1-100`

**Geverifieerd 2026-07-04:** werkt op onze Pro-tier (200, geen trial-headers). Response-rij:
`{ id (pk_xxx), card_info, current_price, change_7d ("+150.0%") }`. Bij trial-toegang komen
`X-Trial-Expires-At` + `X-Trial-Days-Remaining` mee; 403 `{error:"Trial not activated", redeem_url}`
of `{error:"Pro plan required", upgrade_url}` als het plan het niet dekt. `metric=growth` sluit
kaarten zonder 7d-history uit.

**Status onze project:** niet geïntegreerd. Onze eigen Top 10 stijgers/dalers gebruikt CardPriceHistory snapshot-deltas die op de gefilterde Marktprijs werken — preciezer voor onze marktplaats-context dan rauwe CM/TP-deltas. Endpoint is geen prioriteit zolang onze snapshot-data groeit.

### Free Trial (toegevoegd v1.3.0)
Free / Coffee / Early Access tiers kunnen een 7-day trial activeren via dashboard. Trial-headers in elke Pro response: `X-Trial-Expires-At`, `X-Trial-Days-Remaining`. Niet relevant voor ons (Pro-tier sinds 2026-04-19).

### Database cleanup (v1.3.0)
Booster boxes, ETBs, tins, bundles uit historische price-data verwijderd — **historische prijs-tracking dekt nu alleen losse kaarten**. Wij filterden sealed al uit via `isSealedProduct()` in sync, dus geen impact.

#### `GET /sets/:setCode/statistics`
Set-niveau prijsstatistieken: avg/min/max + duurste kaart + 7d trend + rarity breakdown. **Cachen, refresh 1×/dag per set.**

```ts
// Use case: toon op /kaart-database/[setSlug] pagina
// "Gemiddelde prijs: €2,34 | Duurste: Charizard ex €307 | 7d trend: ↑"
```

Optionele `variant=normal|holo` param om alleen die variant te aggregaten.

#### `GET /sets/trending`
Top sets met grootste prijsbeweging laatste 7 of 30 dagen, inclusief top movers per set.

```bash
curl -H "X-API-Key: $KEY" "https://api.pokewallet.io/sets/trending?period=7d&limit=10"
```

**Use case:** homepage "🔥 Trending sets deze week" sectie. Refresh 1×/uur.

#### `GET /sets/:setCode/completion-value`
Geschatte kosten om hele set te completen (low/avg/trend). Per rarity breakdown. Aparte schatting voor TCGPlayer (USD) en CardMarket (EUR) — geen cross-currency conversion.

**Use case:** premium feature voor collectors op set-pagina. On-demand.

**404** retourneert hij voor CardMarket-only sets (negatieve set_id).

### Beeld-endpoints (geverifieerd live 2026-07-04) — onafhankelijk van TCGdex

Beide geven **binaire beelddata** (geen JSON, geen URL) en vereisen de `X-API-Key`-header
(zonder key → **HTTP 401**). Gevolg: **niet hotlinkbaar** in een browser-`<img src>` (dat zou
de key lekken). Gebruik ze om beelden **één keer naar Cloudflare R2 te mirroren** (of via een
eigen backend-proxy-route). Dit is de weg om TCGdex volledig los te laten.

#### `GET /images/:id` ⭐ KAART-AFBEELDINGEN (verving TCGdex-CDN)
Kaartafbeelding als JPEG/PNG met ingebouwd fallback-systeem. Werkt voor TCG-cards (`pk_xxx`)
én CardMarket-only cards (pure hex-hash).

```bash
curl -H "X-API-Key: $KEY" "https://api.pokewallet.io/images/pk_xxx?size=high" --output card.jpg
```

- `size`: `low` (~500px, ~17-50KB) of `high` (~1000px, ~65-200KB). Default `low`.
- **Geverifieerd 2026-07-04:** `pk_da3ec…` (Klink BB #139) → `size=high` 200/JPEG/73KB, `size=low` 200/JPEG/18KB. CM-only voorbeeld-hash → 200/JPEG/65KB. Werkte tijdens een **volledige TCGdex-storing** → PokeWallet serveert eigen bytes.
- **Dekking (live DB):** 20.261/20.282 cards (**99,9%**) hebben een `pokewalletId`. De 21 zonder id (+ 1 edge) kunnen dit endpoint niet gebruiken → hebben een placeholder/fallback nodig.
- **Bonus:** 581 van de 582 cards die nu géén `imageUrl` in de DB hebben, hebben wél een `pokewalletId` — PokeWallet heeft dus beelden voor sets die TCGdex nooit leverde (Shining Legends, Dragon Majesty, McDonald's-collecties, div. promos).
- ⚠️ Sommige gedocumenteerde voorbeeld-`pk_`-ids geven 404 (stale in hun docs) — test altijd met een id uit je eigen `/search`/DB, niet met een doc-voorbeeld.

#### `GET /sets/:setCode/image` — SET-LOGO
Set-logo als PNG. Geverifieerd 2026-07-04: `/sets/24325/image` → 200/`image/png`. Onafhankelijke
bron voor set-logo's; vult ook de 9 sets die in onze DB nooit een `logoUrl` kregen.

## Data structuur — Card response

```jsonc
{
  "id": "pk_4687f4c4a04...",  // pokewallet ID — pk_xxx of hex
  "card_info": {
    "name": "Klink",
    "clean_name": "Klink",
    "set_name": "SV: Black Bolt",
    "set_code": "BLK",
    "set_id": "24325",          // numeric, canonical
    "card_number": "139/086",   // includes total — gebruik split('/')[0] voor pure number
    "rarity": "Illustration Rare",
    "card_type": "Metal",
    "hp": "60.0",
    "stage": "Basic",
    "card_text": null,
    "attacks": ["[M] Hard Gears (10)<br>..."],
    "weakness": "Rx2",
    "resistance": "G-30",
    "retreat_cost": "1.0"
  },
  "tcgplayer": {
    "url": "https://www.tcgplayer.com/product/642261",
    "prices": [
      {
        "sub_type_name": "Normal",         // "Normal" | "Holofoil" | "Reverse Holofoil"
        "low_price": 4.93,
        "mid_price": 5.80,
        "high_price": 62.50,
        "market_price": 5.26,
        "direct_low_price": null,
        "updated_at": "2026-04-19T06:25:00.662298"  // ISO timestamp
      }
    ]
  },
  "cardmarket": {
    "product_name": "Klink (BLK 139)",
    "product_url": "https://www.cardmarket.com/...",
    "prices": [
      {
        "variant_type": "normal",          // "normal" of "holo" (= REVERSE HOLO!)
        "avg": 4.52,
        "low": 2.90,
        "avg1": 5.37,                      // 1-day avg
        "avg7": 5.31,
        "avg30": 4.84,
        "trend": 5.54,
        "updated_at": "2026-04-19T06:04:26.323476"
      }
    ]
  }
}
```

### Cruciale parsing-regels

1. **`cardmarket.prices[].variant_type === "holo"` = REVERSE HOLO** (NIET de holofoil rare-rarity!). Onze `priceReverseAvg/Low/Trend/Avg7/Avg30` mappen op deze variant.
2. **`cardmarket.prices[].variant_type === "normal"`** mapt op onze `priceAvg/Low/Trend/Avg7/Avg30`.
3. **`tcgplayer.prices[].sub_type_name === "Reverse Holofoil"`** is de TCGPlayer-RH (apart van CardMarket-RH).
4. Voor IR/SIR/UR-kaarten: `holo` variant heeft vaak `avg: null, trend: 0` — dat is correct (deze rarities hebben geen RH-printing).
5. **`tcgplayer` of `cardmarket` kan `null` zijn** als die source de kaart niet heeft. Altijd null-check.
6. **`card_number`** kan zijn:
   - `"139"` (gewoon nummer)
   - `"139/086"` (met total, alleen bij sommige cards) — split op `/`
   - `"GG69"` (gallery-prefix)
   - `null` (sealed products zoals mini-tins)

### Variant-handling: Master/Poke Ball patterns

PokeWallet retourneert Master Ball / Poke Ball Pattern variants als **aparte cards** met eigen `pk_xxx` ID maar zelfde `set_code` + `card_number`:

```
"Klink"                        → pk_da3ecc2... (regular IR)
"Klink (Master Ball Pattern)"  → pk_8b8622... (apart record)
"Klink (Poke Ball Pattern)"    → pk_f8dd85... (apart record)
```

**Onze keuze:** behoud 1 Card-row per (set, card_number) in onze DB om Auction/Listing/Claimsale-relaties simpel te houden. Variant-prijzen gaan in `Card.extraVariantsJson` (al bestaand). Detect varianten in pokewallet-response via `name` regex `/\((.*Pattern.*)\)/`.

### Sealed products

Mini-tins en sealed verschijnen ook in pokewallet (`set_code` matched de set, `card_number: null`, `attacks: []`). **Skip deze in onze sync** tenzij we de Sealed Products feature uitwerken (toekomstig).

## Onze project-architectuur

### File structure
```
src/lib/pokewallet/
├── client.ts          # Authenticated fetcher + rate limiting
├── types.ts           # PokewalletCard, PokewalletSet response types
├── set-mapping.ts     # TCGdexSetId ↔ pokewalletSetId lookups
├── pricing.ts         # Map pokewallet response → onze Card schema
├── bulk-refresh.ts    # Per-set refresher (gebruikt /sets/:id endpoint)
└── single-refresh.ts  # On-demand single card via /cards/:id
```

### DB-schema wijzigingen

**`Card` model** (nieuwe kolommen):
```prisma
pokewalletId            String?  @unique  // "pk_xxx" of hex hash
priceTcgplayerNormalLow      Float?
priceTcgplayerNormalMid      Float?
priceTcgplayerNormalMarket   Float?
priceTcgplayerHoloMarket     Float?       // voor cards met dedicated holo
priceTcgplayerReverseMarket  Float?       // de reverse-holo variant
priceTcgplayerUpdatedAt      DateTime?
```

**`CardSet` model**:
```prisma
pokewalletSetId    String?  @unique  // numeric, bv. "24325"
pokewalletSetCode  String?           // "BLK", kan null
```

**Bestaande kolommen** (`priceAvg`, `priceLow`, etc.) blijven — gemapt vanaf pokewallet's CardMarket data. Geen breaking changes downstream.

### Sync-strategie (geverifieerd 2026-04-19 op BB-test)

```
EENMALIG bij eerste setup (~5 calls):
  1. GET /sets → bouw mapping in DB (CardSet.pokewalletSetId)
  2. Manuele review: zijn alle 150+ sets correct gematched?

DAGELIJKS (cron, ~600 calls):
  Voor elke CardSet met pokewalletSetId:
    page = 1
    while (true):
      GET /search?q={pokewalletSetId}&limit=100&page={page}
      voor elke card in response.results:
        - skip als naam matched /\(.*Pattern.*\)/ → variant (apart in extraVariantsJson)
        - skip als card_number == null → sealed product
        - upsert Card (match op (cardSetId, card_number) of pokewalletId)
        - parse cardmarket.prices: variant_type=normal → priceAvg/Low/Trend/Avg7/Avg30
        - parse cardmarket.prices: variant_type=holo  → priceReverseAvg/Low/Trend/Avg7/Avg30
        - parse tcgplayer.prices: per sub_type_name → priceTcgplayer*
        - snapshot CardPriceHistory voor vandaag
      if (page >= response.pagination.total_pages): break
      page++

ON-DEMAND (per kaart-page-view, na cache miss):
  GET /cards/{Card.pokewalletId}
  update Card pricing-velden

PRO FEATURES (asynchroon):
  - SetStatistics: 1×/dag /sets/:id/statistics → SetStatistics tabel
  - TrendingSets: 1×/uur /sets/trending → TrendingSet cache
  - CompletionValue: on-demand bij premium feature aanvraag
```

### Card matching strategie

Pokewallet kan **meerdere records met dezelfde card_number** retourneren (verschillende CardMarket producten). Bij matching:

```ts
// 1. Group PW results by normalized card_number
const pwByNum = new Map<string, PwCard[]>();

// 2. For each DB card, find matching PW candidates
for (const dbCard of dbCards) {
  const num = normalizeNum(dbCard.localId);  // strip "/086" suffix + leading zeros
  const candidates = pwByNum.get(num) ?? [];

  // 3. Prefer exact name match WITH cardmarket prices
  let pw = candidates.find(c =>
    c.card_info.name === dbCard.name &&
    c.cardmarket?.prices?.length
  );

  // 4. Fallback: any candidate with cardmarket data
  if (!pw) pw = candidates.find(c => c.cardmarket?.prices?.length);

  // 5. Last resort: first candidate (may have no prices)
  pw ??= candidates[0];
}
```

**Let op:** Klink #139 in BB heet `"Klink - 139/086"` in pokewallet (NIET `"Klink"`), dus exact-name-match faalt voor sommige IRs. Voeg substring-match toe als naam de card_number bevat: `c.card_info.name.includes(num)` als alternatieve match.

### Wat we behouden van TCGdex
- ~~**Card images**~~ — **ACHTERHAALD (2026-07-04):** TCGdex-CDN bleek een single-point-of-failure (volledige storing → ~90% van de kaarten zonder beeld, want álle `imageUrl`s hotlinken naar `assets.tcgdex.net`). PokeWallet `/images/:id` is nu de bron (99,9% dekking). Doel: TCGdex volledig loslaten door beelden naar R2 te mirroren.
- **Gameplay-fallback** als pokewallet's `card_info.attacks` ooit gaten heeft (zeldzaam)
- **Reverse-holo fallback** (alleen als pokewallet down is)

### Wat verdwijnt
- ❌ pokemontcg.io resolver (`src/lib/tcgdex/ptcgio.ts`) — kan weg
- ❌ tcggo (was niet eens geactiveerd)
- ❌ PriceCharting variants scrape (`src/lib/tcgdex/pricecharting-variants.ts`) — pokewallet doet variants beter
- 🟡 PriceCharting Ungraded (`src/lib/tcgdex/pricecharting-base.ts`) — behouden voor cards >€250 als sanity-check (optioneel)

## Bekende test-cases voor regressie-detectie

Bewaar deze fixtures voor automated tests:

```ts
// tests/fixtures/pokewallet-known-cards.ts
export const KNOWN_CARDS = {
  // De originele bug-kaart — was €14,31, moet ~€4,52 zijn
  klinkBB139: {
    pokewalletId: "pk_da3ecc2705c457452649444b043b74993f43ef89ab38bad90cba0b43ca5d15406127b2b41d473eb383778f15524f1f50",
    expectedAvg: 4.52,  // ±20%
    expectedHasReverseHolo: false,  // IR's hebben geen RH
  },
  // Common BB met RH om te valideren dat we RH correct parsen
  klinkBB061: {
    expectedNormalAvg: 0.03,
    expectedReverseHoloAvg: 0.12,  // CardMarket variant_type=holo
    expectedHasReverseHolo: true,
  },
  // Master Ball variant — apart pokewallet record
  klinkBB061MasterBall: {
    expectedTcgPlayerMarket: 1.58,  // USD
  },
};
```

## Edge cases & valkuilen

1. **`tcgplayer: null`** — kaart bestaat alleen op CardMarket (vaak Japanse sets, oude promos). Skip TCGPlayer-velden.
2. **`cardmarket: null`** — kaart alleen op TCGPlayer. Skip CardMarket-velden.
3. **`cardmarket.prices: []`** — product bestaat maar geen sales-data. Behandel als null.
4. **`avg: null, trend: 0`** voor `holo` variant op IR/SIR/UR — correct (geen RH bestaat). Sla niet op als €0!
5. **Disambiguation response** — alleen relevant bij `set_code` lookup. Bij `set_id` nooit. Wij gebruiken altijd set_id.
6. **`set_id` met negatief teken** (`"-15"`) = CardMarket-only set. `/completion-value` retourneert 404.
7. **Master/Poke Ball patterns** — zelfde card_number maar verschillend `pk_xxx`. Match op `pokewalletId`, niet op `(set, card_number)`.
8. **Mini-tins / sealed** — `card_number: null`. Skip in card-sync, of behandel apart als sealed product.
9. **Updated_at timestamps** — verschillend per CardMarket en TCGPlayer (verschillende scrape-momenten). Bewaar beide afzonderlijk als je freshness wilt tracken.
10. **`card_text` met HTML** — `<br>`, `<strong>`, `<em>` etc. zitten erin. Sanitize voor display of behoud raw met dangerouslySetInnerHTML in een veilige context.
11. **`cardmarket_id: null` in pokewallet response** — pokewallet heeft geen CardMarket linking voor die kaart. Vaak voor 151 commons. Gevolg: de avg-data die wel in response staat is corrupt (wijst naar een ander product). **Onze Marktprijs-formule corrigeert dit automatisch via de extreme-discrepancy check (>5× TP).**
12. **Naam-pattern voor Special Arts**: pokewallet labelt secret rares als `"Klink - 139/086"` (met card_number suffix in name) i.p.v. plain `"Klink"`. Onze matching gebruikt `c.card_info.name.includes(num)` als fallback voor exact-name-match.
13. **Geen image-URL veld IN de card-response** — top-level keys zijn alleen `id, card_info, tcgplayer, cardmarket`. MAAR er is een apart **`GET /images/:id`**-endpoint dat de kaartafbeelding als binaire JPEG/PNG teruggeeft (zie endpoint-sectie hieronder). Sinds 2026-07-04 is dat onze weerbaarheids-route weg van TCGdex — 99,9% van onze cards heeft een `pokewalletId` om het mee aan te roepen.

## Wat NIET in pokewallet zit

- **Per-land EU prijzen** (DE/FR/ES/IT lows) — alleen tcggo had dat. Niet kritisch.
- **Graded prijzen** (PSA/BGS/CGC) — alleen tcggo had dat. Niet kritisch.
- ~~**Card images**~~ — **ACHTERHAALD (2026-07-04):** PokeWallet levert kaart- én set-afbeeldingen wél, via `GET /images/:id` (kaart) en `GET /sets/:id/image` (set-logo). Zie endpoint-sectie.

## Snel-start commando's voor debugging

```bash
# Test de API key werkt
curl -H "X-API-Key: $POKEWALLET_API_KEY" "https://api.pokewallet.io/sets" | jq '.total'

# Check een specifieke kaart (bv. Klink BB #139 bug-kaart)
curl -H "X-API-Key: $POKEWALLET_API_KEY" \
  "https://api.pokewallet.io/search?q=24325%20139" | jq '.results[0].cardmarket.prices'

# Bulk hele set ophalen
curl -H "X-API-Key: $POKEWALLET_API_KEY" \
  "https://api.pokewallet.io/sets/24325?limit=200&page=1" | jq '.cards | length'

# Trending check (Pro feature)
curl -H "X-API-Key: $POKEWALLET_API_KEY" \
  "https://api.pokewallet.io/sets/trending?period=7d&limit=5" | jq '.trending_sets[].set_name'
```

## Werkstroom bij wijzigingen

Wanneer je werkt aan pokewallet-gerelateerde code:

1. **Lees deze skill volledig** — voorkomt het opnieuw uitvogelen van data-shape
2. **Check `src/lib/pokewallet/` voor bestaande resolver** vóór je iets nieuws schrijft
3. **Test met fixtures** uit `tests/fixtures/pokewallet-known-cards.ts` (bovenstaand) om te voorkomen dat je een regression introduceert
4. **Respecteer rate-limiter** — gebruik altijd de wrapper in `client.ts`, nooit `fetch` direct
5. **Snapshot in `CardPriceHistory`** bij elke pricing-update zodat charts blijven werken
6. **Migrations**: schema-wijzigingen via `npx prisma migrate dev --name <descriptive-name>`, NOOIT direct in de DB editen

## Project-context (per 2026-04-19)

- Pokewallet abonnement: **Pro tier** (€20/mnd, 50.000 calls/dag)
- API key zit in `.env.local` als `POKEWALLET_API_KEY`
- Implementatie in **fasen**:
  - **Fase 1** (data-laag): DB-migratie, set-mapping, resolver-skelet
  - **Fase 2** (sync): bulk refresher + bestaande sync-cron ombouwen
  - **Fase 3** (UI): kaart-detail-pagina uitbreiden met per-variant prijzen + RH-blok + sealed-products tab
  - **Fase 4** (PRO features): SetStatistics, TrendingSets, CompletionValue
- TCGdex blijft draaien voor images en als fallback — niet uitschakelen zolang Fase 1-2 niet stabiel is

## Aanverwante bronnen in onze codebase
- Bestaande TCGdex pricing logic (te verving): [src/lib/tcgdex/pricing.ts](../../../src/lib/tcgdex/pricing.ts)
- Bestaande enrich-card resolver: [src/lib/tcgdex/enrich-card.ts](../../../src/lib/tcgdex/enrich-card.ts)
- Bestaande sync cron: [src/app/api/cron/sync-card-prices/route.ts](../../../src/app/api/cron/sync-card-prices/route.ts)
- Schema: [prisma/schema.prisma](../../../prisma/schema.prisma) — `Card`, `CardSet`, `CardPriceHistory` models
