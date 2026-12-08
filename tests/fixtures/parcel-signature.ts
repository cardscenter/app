import type { Strokes } from "@/lib/webshop/parcel-claim-core";

/** Nagemaakte handtekening (lussen, golven en een streep eronder) voor tests en de voorbeeld-PDF. Niet van een echt persoon. */
const curve = (n: number, f: (t: number) => [number, number]) =>
  Array.from({ length: n }, (_, i) => f(i / (n - 1)).map((v) => Math.round(v * 10) / 10) as [number, number]);

export const SIGNATURE: Strokes = [
  // hoofdletter met lus
  curve(70, (t) => [210 + 75 * Math.sin(t * 5.4) - 40 * t, 70 + 215 * t - 45 * Math.sin(t * 6.1)]),
  // golvend vervolg dat kleiner wordt
  curve(170, (t) => [255 + 470 * t + 26 * Math.sin(t * 44), 205 - 18 * t + (62 - 40 * t) * Math.cos(t * 44)]),
  // zwierige streep eronder
  curve(50, (t) => [760 - 560 * t, 285 + 26 * Math.sin(t * 3.4)]),
];
