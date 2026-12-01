import { Box, Download, Map as MapIcon } from "lucide-react";
import { requireAdminPage } from "@/lib/admin";
import { Link } from "@/i18n/navigation";
import { DashboardPageHeader } from "@/components/dashboard/ui/page-header";
import { DashboardSection } from "@/components/dashboard/ui/section";
import { PILL_BTN_SM } from "@/components/ploy/tile-styles";

export const dynamic = "force-dynamic";

const PNG = "/3d/plattegrond-eindresultaat.png";
const SVG = "/3d/plattegrond-eindresultaat.svg";

/**
 * De plattegrond van de winkel zoals hij is ingericht (december 2026), als zwart-witte bouwtekening. Gemaakt uit de
 * gegevens van de 3D-maquette (winkel-3d, `node scripts/floorplan.mjs`) en naar public/3d/ gekopieerd. Admin-only
 * zodat Youri hem overal kan inzien; de PNG is om te bekijken, de SVG blijft scherp op elk formaat.
 */
export default async function FloorPlanPage() {
  await requireAdminPage();
  return (
    <div className="space-y-6">
      <DashboardPageHeader
        title="Plattegrond winkel"
        subtitle="Dubbele Poort 7, Hulst. De inrichting van december 2026, op schaal en rechtstreeks uit het 3D-model gemaakt."
      />
      <DashboardSection
        title="Begane grond"
        icon={<MapIcon className="size-5" />}
        action={
          <div className="flex flex-wrap gap-2">
            <a href={PNG} download className={PILL_BTN_SM}>
              <Download className="size-3.5" /> PNG
            </a>
            <a href={SVG} download className={PILL_BTN_SM}>
              <Download className="size-3.5" /> SVG
            </a>
            <Link href="/info#binnenkijken" className={PILL_BTN_SM}>
              <Box className="size-3.5" /> 3D-maquette
            </Link>
          </div>
        }
      >
        <a href={PNG} target="_blank" rel="noopener noreferrer" className="block overflow-hidden rounded-[12px] bg-white">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={PNG} alt="Plattegrond van Cards Center, Dubbele Poort 7 in Hulst" className="mx-auto h-auto w-full max-w-[900px]" />
        </a>
        <p className="mt-3 text-xs text-muted-foreground">
          Klik op de tekening om hem op volle grootte te openen. Oppervlaktes zijn gemeten tot het hart van de muren (ca. 287 m² inclusief muren).
        </p>
      </DashboardSection>
    </div>
  );
}
