import type { Metadata } from "next";

/**
 * SEO (2026-12-05): de inkooppagina's van de app staan niet in Google. Verkopen aan Cards Center
 * loopt via de verkooppagina van de webshop (cards-center.nl); twee eigen sites op dezelfde
 * zoekwoorden ("pokemon kaarten verkopen") beconcurreerden elkaar. `follow` blijft, zodat links
 * gewoon gevolgd worden. Niet in robots.txt blokkeren: dan ziet Google de noindex niet.
 */
export const metadata: Metadata = {
  robots: { index: false, follow: true },
};

export default function VerkopenLayout({ children }: { children: React.ReactNode }) {
  return children;
}
