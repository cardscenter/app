import { Bell, Mail, Package, BellOff } from "lucide-react";
import { requireAdminPage } from "@/lib/admin";
import { getRestockOverview } from "@/lib/webshop/restock";
import { DashboardPageHeader } from "@/components/dashboard/ui/page-header";
import { DashboardSection } from "@/components/dashboard/ui/section";
import { EmptyState } from "@/components/dashboard/ui/empty-state";
import { StatCard } from "@/components/dashboard/ui/stat-card";
import { Callout } from "@/components/dashboard/ui/callout";
import { TABLE_CELL, TABLE_HEAD } from "@/components/ploy/tile-styles";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

const fmtDate = (d: Date | null) =>
  d ? new Intl.DateTimeFormat("nl-NL", { timeZone: "Europe/Amsterdam", day: "numeric", month: "short", year: "numeric" }).format(d) : "nog niet";

/**
 * Admin: voorraadmeldingen van de webshop cards-center.nl (2026-12-02). Per uitverkocht artikel hoeveel klanten
 * wachten op een mail; handig voor de inkoop. De mails gaan elke dag om 19:30 (job webshop-restock-digest).
 */
export default async function AdminWebshopRestockPage() {
  await requireAdminPage();
  const o = await getRestockOverview();

  return (
    <div className="space-y-6">
      <DashboardPageHeader
        title="Webshop-meldingen"
        subtitle="Klanten die bij een uitverkocht artikel op Melding klikten. Elke dag om 19:30 krijgen ze één mail met wat weer op voorraad is; daarna is hun melding afgerond."
      />

      {!o.shopifyConfigured && (
        <Callout tone="yellow" title="Shopify-koppeling staat uit">
          Zet SHOPIFY_CLIENT_ID en SHOPIFY_CLIENT_SECRET in Railway. Zonder die twee worden meldingen wel bewaard, maar gaan er om 19:30 geen mails uit.
        </Callout>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Wachtende meldingen" value={o.activeCount} icon={Bell} tone="yellow" />
        <StatCard label="Uitverkochte artikelen" value={o.rows.length} icon={Package} tone="blue" />
        <StatCard label="Gemaild, laatste 30 dagen" value={o.notified30} icon={Mail} tone="green" />
        <StatCard label="Afgemeld, laatste 30 dagen" value={o.cancelled30} icon={BellOff} tone="pink" hint={`${o.emailCount} unieke e-mailadressen wachten`} />
      </div>

      {o.rows.length === 0 ? (
        <EmptyState icon={Bell} title="Nog geen meldingen" description="Zodra een klant bij een uitverkocht artikel op Melding klikt, verschijnt het artikel hier." />
      ) : (
        <DashboardSection title="Meest gevraagd" contentClassName="px-0 pb-0 pt-4 sm:px-0 sm:pb-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className={cn(TABLE_HEAD, "bg-[var(--background)]")}>
                <tr>
                  <th className={TABLE_CELL}>Artikel</th>
                  <th className={cn(TABLE_CELL, "text-right")}>Wachtend</th>
                  <th className={TABLE_CELL}>Oudste aanvraag</th>
                  <th className={TABLE_CELL}>Laatst gemaild</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {o.rows.map((r) => (
                  <tr key={r.variantId} className="transition-colors hover:bg-[var(--background)]/60">
                    <td className="px-4 py-3">
                      <a
                        href={`${r.shopBase}/products/${encodeURIComponent(r.handle)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-3 font-semibold text-foreground hover:text-primary"
                      >
                        {r.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={`${r.imageUrl}${r.imageUrl.includes("?") ? "&" : "?"}width=80`} alt="" className="h-12 w-auto shrink-0 rounded" />
                        ) : (
                          <span className="grid size-12 shrink-0 place-items-center rounded bg-[var(--background)]"><Package className="size-4 text-muted-foreground" /></span>
                        )}
                        <span className="line-clamp-2">{r.title}</span>
                      </a>
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums">{r.waiting}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">{fmtDate(r.oldest)}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">{fmtDate(r.lastNotified)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </DashboardSection>
      )}
    </div>
  );
}
