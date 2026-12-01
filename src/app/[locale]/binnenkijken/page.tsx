import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { formatShopAddress, PLATFORM } from "@/lib/platform-config";
import { CenteredHero, CtaButton } from "@/components/ploy";
import { Panel } from "@/components/ploy/panel";
import { Shop3d } from "@/components/community/shop-3d";

export const dynamic = "force-dynamic";

const WEBSITE = "https://cards-center.nl";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "community" });
  return { title: `${t("shop3dTitle")} | Cards Center`, description: t("shop3dMeta") };
}

/**
 * Binnenkijken: de 3D-maquette van de winkel op een eigen pagina (Youri, 2026-12-02: niet op de homepage, wel ernaar
 * linken; /info linkt hierheen). De viewer zelf komt uit public/3d/ (project winkel-3d). ?ruimte=winkel|speelruimte|
 * eethoek|achter|vooraanzicht in de link opent meteen die ruimte.
 */
export default async function ShopInsidePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("community");
  const mapsUrl = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${PLATFORM.shop.name}, ${formatShopAddress()}`)}`;

  return (
    <div className="cc-landing overflow-clip">
      <CenteredHero title={t("shop3dTitle")} description={t("shop3dIntro")} />
      <Panel color="white" padding="sm">
        <Shop3d
          hrefs={{
            shop: WEBSITE,
            play: `/${locale}/evenementen`,
            lounge: `/${locale}/bestellen?modus=bar`,
            back: WEBSITE,
            facade: mapsUrl,
          }}
        />
        <div className="mt-8 flex flex-wrap justify-center gap-2">
          <CtaButton href="/info" variant="dark">
            {t("infoTitle")}
          </CtaButton>
          <CtaButton href="/evenementen" variant="red">
            {t("toEvents")}
          </CtaButton>
        </div>
      </Panel>
    </div>
  );
}
