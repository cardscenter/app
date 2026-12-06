import localFont from "next/font/local";

/**
 * Site-brede lettertypes (design-pass 2026-10, Ploy-stijl): Geist voor alle
 * tekst, Geist Mono voor codes/tickets, Anton voor de grote uppercase
 * display-koppen (opt-in via `.cc-display` of `font-display`). Alle drie gratis
 * (OFL).
 *
 * Sinds 2026-12-07 staan de bestanden in de app (`src/app/fonts/*.woff2`, de
 * Latin-subset van Google Fonts, variabel waar mogelijk) en niet meer via
 * `next/font/google`: die haalt ze bij elke build bij Google op, en toen dat op
 * Railway even mislukte faalde de hele deploy ("next/font/google queries have
 * exactly one entry"). Nieuw lettertype = ook als bestand toevoegen.
 */
export const bodyFont = localFont({ src: "./fonts/geist-latin.woff2", weight: "100 900", variable: "--font-geist", display: "swap" });
export const monoFont = localFont({ src: "./fonts/geist-mono-latin.woff2", weight: "100 900", variable: "--font-geist-mono", display: "swap" });
export const displayFont = localFont({ src: "./fonts/anton-latin.woff2", weight: "400", variable: "--font-anton", display: "swap" });
