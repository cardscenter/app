import { PackageSearch } from "lucide-react";
import type { Prisma } from "@prisma/client";
import { Link } from "@/i18n/navigation";
import { requireAdminPage } from "@/lib/admin";
import { prisma } from "@/lib/prisma";
import { claimView } from "@/lib/webshop/parcel-claim";
import { deadlineText, trackLine } from "@/lib/webshop/parcel-claim-email";
import { CLAIM_TEXT } from "@/lib/webshop/parcel-claim-text";
import { isSendcloudConfigured } from "@/lib/webshop/sendcloud";
import { CLAIM_STATUS } from "@/components/admin/parcel-claim-status";
import { Callout } from "@/components/dashboard/ui/callout";
import { EmptyState } from "@/components/dashboard/ui/empty-state";
import { DashboardPageHeader } from "@/components/dashboard/ui/page-header";
import { StatusBadge } from "@/components/dashboard/ui/status-badge";
import { INPUT, PILL_BTN } from "@/components/ploy/tile-styles";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

const TAKE = 100;
const fmt = (d: Date) => new Intl.DateTimeFormat("nl-NL", { timeZone: "Europe/Amsterdam", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(d);

/** Admin: pakketproblemen die klanten van de webshop hebben gemeld (2026-12-09). Open eerst, oudste bovenaan. */
export default async function AdminParcelClaimsPage({ searchParams }: { searchParams: Promise<{ tab?: string; q?: string }> }) {
  await requireAdminPage();
  const sp = await searchParams, tab = sp.tab === "gesloten" ? "gesloten" : "open", q = (sp.q ?? "").trim().slice(0, 100);
  const where: Prisma.ParcelClaimWhereInput = q
    ? { OR: ["reference", "orderName", "fullName", "email", "trackingNumber"].map((f) => ({ [f]: { contains: q } })) }
    : { closedAt: tab === "open" ? null : { not: null } };
  const [rows, open, closed] = await Promise.all([
    prisma.parcelClaim.findMany({ where, orderBy: { createdAt: !q && tab === "open" ? "asc" : "desc" }, take: TAKE }),
    prisma.parcelClaim.count({ where: { closedAt: null } }),
    prisma.parcelClaim.count({ where: { closedAt: { not: null } } }),
  ]);
  const tabs = [{ key: "open", label: `Open (${open})` }, { key: "gesloten", label: `Gesloten (${closed})` }];

  return (
    <div className="space-y-6">
      <DashboardPageHeader title="Pakketmeldingen" subtitle="Problemen met een pakket die klanten in de webshop hebben gemeld." />
      {!isSendcloudConfigured() && (
        <Callout tone="yellow" title="Sendcloud staat uit">Zet SENDCLOUD_PUBLIC_KEY en SENDCLOUD_SECRET_KEY in Railway. Zonder die twee tonen we alleen de status uit Shopify.</Callout>
      )}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-2">
          {tabs.map((t) => (
            <Link key={t.key} href={`/dashboard/admin/pakketmeldingen?tab=${t.key}`} aria-current={!q && tab === t.key ? "page" : undefined}
              className={cn("cc-pill inline-flex h-9 items-center whitespace-nowrap px-4 text-sm font-semibold", !q && tab === t.key ? "bg-foreground text-white" : "bg-white text-foreground/70 transition-colors hover:text-foreground")}>
              {t.label}
            </Link>
          ))}
        </div>
        <form className="flex gap-2 sm:w-96">
          <input name="q" defaultValue={q} placeholder="Kenmerk, order, naam of code" aria-label="Zoeken in pakketmeldingen" className={INPUT} />
          <button type="submit" className={PILL_BTN}>Zoek</button>
        </form>
      </div>

      {rows.length === 0 ? (
        <EmptyState icon={PackageSearch} title={q ? "Niets gevonden" : tab === "open" ? "Geen open meldingen" : "Nog geen gesloten meldingen"} description={q ? "Controleer het kenmerk of ordernummer." : undefined} />
      ) : (
        <ul className="space-y-3">
          {rows.map(claimView).map((c) => {
            const s = CLAIM_STATUS[c.status], deadline = c.closedAt ? null : deadlineText(c);
            return (
              <li key={c.id}>
                <Link href={`/dashboard/admin/pakketmeldingen/${c.id}`} className="dash-card block p-5 transition-colors hover:bg-[var(--background)]/60">
                  <div className="flex flex-wrap items-center gap-2">
                    {s && <StatusBadge tone={s.tone}>{s.label}</StatusBadge>}
                    {c.receivedAt && <StatusBadge tone="success">Toch ontvangen</StatusBadge>}
                    {c.addressCheck.verdict === "DIFFERENT" && <StatusBadge tone="danger">Adres wijkt af</StatusBadge>}
                    {!c.purgedAt && (!c.customerMailedAt || !c.shopMailedAt) && <StatusBadge tone="danger">Mail mislukt</StatusBadge>}
                    <span className="ml-auto text-xs text-muted-foreground">{fmt(c.createdAt)}</span>
                  </div>
                  <p className="mt-2 font-semibold text-foreground">{CLAIM_TEXT.nl.kind[c.kind]}</p>
                  <p className="mt-0.5 text-sm text-muted-foreground">{[c.orderName, c.fullName, CLAIM_TEXT.nl.type[c.parcelType], c.reference].filter(Boolean).join(" · ")}</p>
                  <p className="mt-2 text-sm text-foreground">{trackLine(c.track)}{deadline && <span className="text-muted-foreground"> · {deadline}</span>}</p>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {rows.length === TAKE && <p className="text-sm text-muted-foreground">Je ziet de eerste {TAKE}. Zoek op kenmerk of ordernummer voor andere meldingen.</p>}
    </div>
  );
}
