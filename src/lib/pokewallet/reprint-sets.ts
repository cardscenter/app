/**
 * Herdruksets (Classic Collection). Op deze kaarten staat het nummer van de ORIGINELE kaart (Charizard 4/102), terwijl
 * TCGdex ze 001 t/m 030 nummert (30th) of er een A achter zet (Celebrations). PokeWallet gebruikt het gedrukte nummer.
 * Gewoon op nummer koppelen geeft dus foute prijzen: 30th-kaart 004 (Genesect) zou de prijs van Charizard 4/102 krijgen.
 * Daarom een vaste tabel: localId -> gedrukt nummer. De sync controleert ook de naam (syncReprints in sync.ts).
 * Sleutel = CardSet.tcgdexSetId.
 */
export interface ReprintSet { pokewalletSetId: string; printed: Record<string, string> }

export const REPRINT_SETS: Record<string, ReprintSet> = {
  // 30th Celebration: Classic Collection
  "30th-c": {
    pokewalletSetId: "24837",
    printed: {
      "001": "004/102", "002": "005/109", "003": "011/113", "004": "011/101", "005": "018/132", "006": "019/109", "007": "025/111",
      "008": "033/181", "009": "041/122", "010": "043/146", "011": "047/127", "012": "050/185", "013": "057/111", "014": "058/102",
      "015": "069/132", "016": "085/124", "017": "089/149", "018": "094/102", "019": "099/102", "020": "100/102", "021": "101/101",
      "022": "106/106", "023": "106/160", "024": "106/105", "025": "108/115", "026": "114/264", "027": "123/172", "028": "138/202",
      "029": "149/147", "030": "203/193",
    },
  },
  // Celebrations: Classic Collection (zit bij ons in de set Celebrations)
  cel25: {
    pokewalletSetId: "2931",
    printed: {
      "2A": "002/102", "4A": "004/102", "8A": "008/082", "9A": "009/095", "15A1": "015/102", "15A2": "015/082", "15A3": "015/132",
      "15A4": "015/106", "17A": "017/017", "20A": "020/111", "24A": "024/053", "54A": "054/099", "60A": "060/145", "66A": "066/064",
      "73A": "073/102", "76A": "076/108", "86A": "086/109", "88A": "088/092", "93A": "093/101", "97A": "097/146", "107A": "107/123",
      "109A": "109/111", "113A": "113/114", "114A": "114/114", "145A": "145/147",
    },
  },
};

/** Sets die bij TCGdex anders heten dan bij PokeWallet, waardoor ze nooit kaarten kregen (naam zonder tekens -> TCGdex-id) */
export const TCGDEX_SET_ALIASES: Record<string, string> = { "30thcelebrationclassiccollection": "30th-c" };

export const printedNumber = (tcgdexSetId: string | null, localId: string | null): string | null =>
  (tcgdexSetId && localId && REPRINT_SETS[tcgdexSetId]?.printed[localId]) || null;

/** "004/102" en "4/102" zijn gelijk */
export const printedKey = (s: string | null | undefined): string => (s ?? "").split("/").map((x) => x.trim().replace(/^0+(?=\d)/, "")).join("/");

const plain = (s: string) => s.toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");
/** "Gengar" hoort bij "Gengar (Prime)", niet bij "Charizard" */
export const sameCardName = (a: string, b: string): boolean => {
  const x = plain(a), y = plain(b);
  return !!x && !!y && (x.startsWith(y) || y.startsWith(x));
};
