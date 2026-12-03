import { Coins, Landmark, Percent, ShoppingBag } from "lucide-react";
import { requireAdminPage } from "@/lib/admin";
import { prisma } from "@/lib/prisma";
import { isShopifyConfigured } from "@/lib/webshop/shopify-admin";
import { cardmarketPurchases, quarterSummaryFrom, round2 } from "@/lib/webshop/margin-config";
import { Link } from "@/i18n/navigation";
import { DashboardPageHeader } from "@/components/dashboard/ui/page-header";
import { DashboardSection } from "@/components/dashboard/ui/section";
import { EmptyState } from "@/components/dashboard/ui/empty-state";
import { StatCard } from "@/components/dashboard/ui/stat-card";
import { Callout } from "@/components/dashboard/ui/callout";
import { PILL_BTN_SM, PILL_INK, TABLE_CELL, TABLE_HEAD } from "@/components/ploy/tile-styles";
import { CardmarketMonths, MarginPurchases, PayoutTable, SyncPayoutsButton } from "@/components/admin/webshop-margin/margin-client";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

const eur = (n: number) => new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR" }).format(n);

function todayAmsterdam() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Amsterdam" }).format(new Date()); // "2026-12-04"
}

/**
 * Admin: webshop-margeregeling (2026-12-04). Losse kaarten zijn ingekocht bij particulieren en vallen onder de
 * margeregeling met globalisatie. Per Shopify-uitbetaling de verdeling (voor het splitsen van de bankregel in Jortt),
 * inkoop per Cardmarket-maand en per inkoopbon, en per kwartaal de btw over de marge.
 */
export default async function AdminWebshopMarginPage({ searchParams }: { searchParams: Promise<{ jaar?: string }> }) {
  await requireAdminPage();
  const today = todayAmsterdam();
  const { jaar } = await searchParams;
  const year = /^\d{4}$/.test(jaar ?? "") ? Number(jaar) : Number(today.slice(0, 4));

  // alle jaren ophalen: een negatieve marge schuift door over de jaargrens (akkoord boekhouder)
  const [allSpecs, months, allPurchases] = await Promise.all([
    prisma.shopifyPayoutSpec.findMany({ orderBy: { date: "desc" } }),
    prisma.cardmarketMonth.findMany({ orderBy: { month: "asc" } }),
    prisma.marginPurchase.findMany({ orderBy: { date: "desc" } }),
  ]);
  const specs = allSpecs.filter((s) => s.date.startsWith(String(year)));
  const years = [...new Set([...allSpecs.map((s) => Number(s.date.slice(0, 4))), Number(today.slice(0, 4))])].sort();

  const cmAll = cardmarketPurchases(months);
  const cmYear = cmAll.filter((m) => m.month.startsWith(String(year)));
  const allOther = allPurchases.map((p) => ({ id: p.id, date: p.date.toISOString().slice(0, 10), source: p.source, description: p.description, amount: p.amount }));
  const otherRows = allOther.filter((p) => p.date.startsWith(String(year)));
  const quarters = quarterSummaryFrom(year, allSpecs, cmAll, allOther);
  const totals = {
    marginRevenue: round2(quarters.reduce((a, q) => a + q.marginRevenue, 0)),
    purchases: round2(quarters.reduce((a, q) => a + q.purchases, 0)),
    vat: round2(quarters.reduce((a, q) => a + q.vat, 0)),
    vatWithout: round2(quarters.reduce((a, q) => a + q.vatWithoutScheme, 0)),
  };
  const currentQuarter = Math.floor((Number(today.slice(5, 7)) - 1) / 3) + 1;
  const hasEarlierThanYear = months.some((m) => m.month < `${year}-01`);

  return (
    <div className="space-y-6">
      <DashboardPageHeader
        title="Webshop-marge"
        subtitle="Losse kaarten vallen onder de margeregeling (globalisatie): per kwartaal btw over omzet margekaarten min inkoop van particulieren. Per Shopify-uitbetaling zie je hoe je de bankregel in Jortt splitst."
        action={<SyncPayoutsButton />}
      />

      {!isShopifyConfigured() && (
        <Callout tone="yellow" title="Shopify-koppeling staat uit">
          Zet SHOPIFY_CLIENT_ID en SHOPIFY_CLIENT_SECRET. Zonder die twee kunnen de uitbetalingen niet worden opgehaald.
        </Callout>
      )}

      {years.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {years.map((y) => (
            <Link key={y} href={`/dashboard/admin/webshop-marge?jaar=${y}`} className={y === year ? PILL_INK : PILL_BTN_SM}>
              {y}
            </Link>
          ))}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label={`Omzet margekaarten ${year}`} value={eur(totals.marginRevenue)} icon={ShoppingBag} tone="blue" hint={`${specs.length} uitbetalingen, na terugbetalingen`} />
        <StatCard label="Inkoop margegoederen" value={eur(totals.purchases)} icon={Coins} tone="yellow" hint="Cardmarket per maand + inkoopbonnen" />
        <StatCard label="Btw over de marge" value={eur(totals.vat)} icon={Percent} tone="green" hint="Volgens de globalisatieregeling" />
        <StatCard label="Btw zonder margeregeling" value={eur(totals.vatWithout)} icon={Landmark} tone="pink" hint={`Verschil ${eur(round2(totals.vatWithout - totals.vat))}`} />
      </div>

      <DashboardSection
        title="Per kwartaal"
        description="Btw = (omzet margekaarten − inkoop margegoederen) × 21/121. Een negatieve marge schuift door naar het volgende kwartaal, ook over de jaargrens heen. Zolang de inkoop niet is ingevuld, is de btw hier te hoog."
        contentClassName="px-0 pb-0 pt-4 sm:px-0 sm:pb-0"
      >
        <div className="overflow-x-auto">
          <table className="w-full text-sm tabular-nums">
            <thead className={cn(TABLE_HEAD, "bg-[var(--background)]")}>
              <tr>
                <th className={TABLE_CELL}>Kwartaal</th>
                <th className={cn(TABLE_CELL, "text-right")}>Omzet marge</th>
                <th className={cn(TABLE_CELL, "text-right")}>Inkoop Cardmarket</th>
                <th className={cn(TABLE_CELL, "text-right")}>Overige inkoop</th>
                <th className={cn(TABLE_CELL, "text-right")}>Doorgeschoven</th>
                <th className={cn(TABLE_CELL, "text-right")}>Marge</th>
                <th className={cn(TABLE_CELL, "text-right")}>Btw over marge</th>
                <th className={cn(TABLE_CELL, "text-right")}>Omzet 21% + verzending</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {quarters.map((q) => {
                const future = year > Number(today.slice(0, 4)) || (year === Number(today.slice(0, 4)) && q.quarter > currentQuarter);
                return (
                  <tr key={q.key} className={cn(future && "text-muted-foreground")}>
                    <td className="whitespace-nowrap px-4 py-3 font-semibold">
                      K{q.quarter} {year}
                      {year === Number(today.slice(0, 4)) && q.quarter === currentQuarter && <span className="ml-2 text-xs font-normal text-muted-foreground">loopt</span>}
                    </td>
                    <td className="px-4 py-3 text-right">{eur(q.marginRevenue)}</td>
                    <td className="px-4 py-3 text-right">{eur(q.cardmarket)}</td>
                    <td className="px-4 py-3 text-right">{eur(q.otherPurchases)}</td>
                    <td className="px-4 py-3 text-right text-muted-foreground">{q.carriedIn ? eur(q.carriedIn) : "-"}</td>
                    <td className="px-4 py-3 text-right">{eur(q.margin)}</td>
                    <td className="px-4 py-3 text-right font-semibold">{eur(q.vat)}</td>
                    <td className="px-4 py-3 text-right text-muted-foreground">{eur(q.normalRevenue)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </DashboardSection>

      <DashboardSection
        title="Uitbetalingen"
        description="Elke uitbetaling uit Shopify Payments, verdeeld naar de bestellingen erin. De som is precies het bedrag op je Rabo-rekening. Kopieer de verdeling om de bankregel in Jortt te splitsen."
        contentClassName="px-0 pb-0 pt-4 sm:px-0 sm:pb-0"
      >
        {specs.length === 0 ? (
          <div className="px-4 pb-4 sm:px-6">
            <EmptyState icon={Landmark} title="Nog geen uitbetalingen" description="Klik op Uitbetalingen bijwerken om ze uit Shopify op te halen." compact />
          </div>
        ) : (
          <PayoutTable
            rows={specs.map((s) => ({
              id: s.id, date: s.date, status: s.status, partialOrders: s.partialOrders, amount: s.amount, marge: s.marge, normaal: s.normaal,
              ship: s.ship, refundMarge: s.refundMarge, refundNormaal: s.refundNormaal, refundShip: s.refundShip, fees: s.fees, adjust: s.adjust, other: s.other,
            }))}
          />
        )}
      </DashboardSection>

      <DashboardSection
        title="Inkoop Cardmarket"
        description="Per maand wat je naar Cardmarket hebt overgemaakt en je saldo aan het eind van de maand. Inkoop = overgemaakt − (eindsaldo − beginsaldo). Alleen voor aankopen bij particulieren."
      >
        <CardmarketMonths
          rows={[...cmYear].reverse().map((m) => ({ month: m.month, deposits: m.deposits, endBalance: m.endBalance, startBalance: m.startBalance, begin: m.begin, purchases: m.purchases, note: months.find((x) => x.month === m.month)?.note ?? null }))}
          defaultMonth={today.slice(0, 7)}
          hasEarlier={hasEarlierThanYear}
        />
      </DashboardSection>

      <DashboardSection title="Overige inkoop" description="Collecties uit de winkel en andere inkoop van particulieren, per inkoopbon. Bewaar de bon zelf bij je administratie.">
        <MarginPurchases rows={otherRows} defaultDate={today} />
      </DashboardSection>
    </div>
  );
}
