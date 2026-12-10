import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { CalendarClock, Check, Download, ExternalLink, FileText, MapPin, MailWarning, PackageCheck } from "lucide-react";
import { requireAdminPage } from "@/lib/admin";
import { prisma } from "@/lib/prisma";
import { claimView, ensureContentValue } from "@/lib/webshop/parcel-claim";
import { CLAIM_STATUSES, INSURANCE_STATUSES, type PhotoKind } from "@/lib/webshop/parcel-claim-core";
import { addressSummary, claimAddress, deadlineText, insuranceText, shopifyOrderUrl, trackLine, trackStep } from "@/lib/webshop/parcel-claim-email";
import { CLAIM_TEXT } from "@/lib/webshop/parcel-claim-text";
import { CopyCommandButton, InsuranceClaimForm, ParcelClaimForm, RefreshTrackingButton, ResendMailButton } from "@/components/admin/parcel-claim-form";
import { CLAIM_STATUS, INSURANCE_STATUS } from "@/components/admin/parcel-claim-status";
import { Callout } from "@/components/dashboard/ui/callout";
import { DashboardPageHeader } from "@/components/dashboard/ui/page-header";
import { DashboardSection } from "@/components/dashboard/ui/section";
import { StatusBadge } from "@/components/dashboard/ui/status-badge";
import { PILL_BTN, PILL_BTN_SM } from "@/components/ploy/tile-styles";

export const dynamic = "force-dynamic";

const fmt = (d: Date | null) => (d ? new Intl.DateTimeFormat("nl-NL", { timeZone: "Europe/Amsterdam", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(d) : null);
const LANGUAGE = { nl: "Nederlands", en: "Engels", de: "Duits" };

function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid gap-x-6 gap-y-2.5 text-sm sm:grid-cols-[180px_minmax(0,1fr)]">
      {rows.filter(([, v]) => v !== null && v !== undefined && v !== "").map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-muted-foreground">{k}</dt>
          <dd className="mb-1 min-w-0 whitespace-pre-wrap break-words font-medium text-foreground sm:mb-0">{v}</dd>
        </div>
      ))}
    </dl>
  );
}
const Out = ({ href, children }: { href: string; children: ReactNode }) => (
  <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-primary hover:underline">{children}<ExternalLink className="size-3.5" /></a>
);

export default async function AdminParcelClaimPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdminPage();
  const row = await prisma.parcelClaim.findUnique({ where: { id: (await params).id }, include: { files: { orderBy: { createdAt: "asc" } } } });
  if (!row) notFound();
  const c = claimView(row), nl = CLAIM_TEXT.nl, s = CLAIM_STATUS[c.status], address = addressSummary(c.addressCheck), deadline = c.closedAt ? null : deadlineText(c);
  const showInsurance = !c.purgedAt && c.kind !== "WRONG_ITEM", ins = showInsurance ? insuranceText(await ensureContentValue(row), c) : null, insState = c.insuranceStatus ? INSURANCE_STATUS[c.insuranceStatus] : null;
  const pdf = row.files.find((f) => f.kind === "PDF"), photos = row.files.filter((f) => f.kind !== "PDF"), fileUrl = (id: string) => `/api/admin/parcel-claims/files/${id}`;

  return (
    <div className="space-y-6">
      <DashboardPageHeader
        backHref="/dashboard/admin/pakketmeldingen" backLabel="Alle pakketmeldingen" title={c.reference} subtitle={`${nl.kind[c.kind]}, gemeld op ${fmt(c.createdAt)}`}
        action={<>{s && <StatusBadge tone={s.tone}>{s.label}</StatusBadge>}{pdf && <a href={fileUrl(pdf.id)} target="_blank" rel="noopener noreferrer" className={PILL_BTN}><FileText className="size-4" /> Verklaring</a>}</>}
      />

      {c.purgedAt ? (
        <Callout tone="blue" title="Gegevens opgeruimd">De persoonsgegevens en bestanden zijn verwijderd op {fmt(c.purgedAt)}, 12 maanden na het sluiten.</Callout>
      ) : (
        <div className="space-y-3">
          {c.receivedAt && <Callout tone="green" icon={PackageCheck} title="De klant heeft het pakket toch ontvangen">Doorgegeven op {fmt(c.receivedAt)}.</Callout>}
          {!c.customerMailedAt && <Callout tone="pink" icon={MailWarning} title="De klant heeft geen bevestiging gekregen" action={<ResendMailButton id={c.id} />}>De mail naar {c.email} is mislukt.</Callout>}
          {!c.shopMailedAt && <Callout tone="yellow" icon={MailWarning} title="Jullie eigen mail over deze melding is mislukt">Alles staat wel op deze pagina.</Callout>}
          <Callout tone={address.ok ? "green" : "pink"} icon={MapPin} title={address.title}>{address.lines.length > 0 && address.lines.map((l) => <p key={l}>{l}</p>)}</Callout>
          {deadline && <Callout tone="blue" icon={CalendarClock} title={deadline} />}
          {ins?.claimBefore && !c.insuranceStatus && <Callout tone={ins.late ? "pink" : "yellow"} icon={CalendarClock} title={ins.late ? `De termijn bij XCover liep af op ${fmt(ins.claimBefore)}` : `Verzekerd: dien de claim bij XCover in vóór ${fmt(ins.claimBefore)}`} />}
        </div>
      )}

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-6">
          <DashboardSection title="Zending" action={!c.purgedAt && c.trackingNumber ? <RefreshTrackingButton id={c.id} /> : undefined}>
            <Facts rows={[
              ["Bestelling", <Out key="o" href={shopifyOrderUrl(c.orderId)}>{c.orderName}</Out>], ["Besteld op", fmt(c.orderedAt)], ["Verzonden op", fmt(c.shippedAt)], ["Vervoerder", c.carrierName],
              ["Trackingcode", c.trackingNumber && (c.trackingUrl ? <Out key="t" href={c.trackingUrl}>{c.trackingNumber}</Out> : c.trackingNumber)], ["Soort zending", nl.type[c.parcelType]],
              ["Status", trackLine(c.track)], ["Gecontroleerd op", fmt(c.trackCheckedAt)],
            ]} />
            {c.track.steps.length > 1 && (
              <ol className="mt-5 space-y-2 rounded-[14px] bg-[var(--background)] p-4 text-sm">
                {c.track.steps.map(trackStep).map((x, i) => (
                  <li key={i} className="flex flex-wrap justify-between gap-x-4"><span className={i ? "text-foreground/70" : "font-semibold"}>{x.label}</span><span className="text-muted-foreground">{x.at}</span></li>
                ))}
              </ol>
            )}
          </DashboardSection>

          {!c.purgedAt && (
            <DashboardSection title="Klant">
              <Facts rows={[["Naam", c.fullName], ["Ingevuld adres", claimAddress(c)], ["E-mail", <a key="m" href={`mailto:${c.email}`} className="font-semibold text-primary hover:underline">{c.email}</a>], ["Telefoon", c.phone], ["Taal", LANGUAGE[c.locale]]]} />
            </DashboardSection>
          )}

          <DashboardSection title="Wat de klant meldt">
            <Facts rows={[
              ["Melding", nl.kind[c.kind]], ["Artikelen", c.items.map((i) => `${i.qty} x ${i.title}`).join("\n")], ["Kreeg in plaats daarvan", c.receivedInstead], ["Toelichting", c.explanation],
              ["Open of dichtgeplakt", c.wasOpened && nl.opened[c.wasOpened as keyof typeof nl.opened]], ["Verpakking bewaard", c.kind === "DAMAGED" ? (c.hasPackaging ? "Ja" : "Nee") : null],
              ["Ondertekend", c.signedAt && [c.place, fmt(c.signedAt)].filter(Boolean).join(", ")],
            ]} />
            {(c.statements.length > 0 || c.checks.length > 0) && (
              <ul className="mt-5 space-y-2 text-sm">
                {[...c.statements.map((k) => nl.statement[k]), ...c.checks.map((k) => nl.check[k])].map((x) => <li key={x} className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-primary" />{x}</li>)}
              </ul>
            )}
          </DashboardSection>

          {photos.length > 0 && (
            <DashboardSection title={`Foto's (${photos.length})`}>
              <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3">
                {photos.map((f) => (
                  <li key={f.id}>
                    <a href={fileUrl(f.id)} target="_blank" rel="noopener noreferrer" className="block">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={fileUrl(f.id)} alt={nl.photo[f.kind as PhotoKind]} loading="lazy" className="aspect-square w-full rounded-[12px] bg-[var(--background)] object-cover" />
                      <span className="mt-1.5 block text-xs font-medium text-muted-foreground">{nl.photo[f.kind as PhotoKind]}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </DashboardSection>
          )}
        </div>

        {!c.purgedAt && (
          <div className="space-y-6">
            <DashboardSection title="Afhandelen">
              <ParcelClaimForm id={c.id} status={c.status} note={c.internalNote ?? ""} language={LANGUAGE[c.locale]} statuses={CLAIM_STATUSES.map((v) => ({ value: v, label: CLAIM_STATUS[v].label }))} />
            </DashboardSection>
            {ins && (
              <DashboardSection title="Verzekering en claim" action={insState ? <StatusBadge tone={insState.tone}>{insState.label}</StatusBadge> : undefined}>
                <p className="text-sm text-foreground/80">{ins.text}</p>
                {(ins.insured || c.insuranceStatus) && (
                  <div className="mt-4 space-y-4">
                    <p className="text-sm text-muted-foreground">Het dossier bevat de verklaring, een orderoverzicht, de foto&apos;s en de claimtekst. Plak je de opdracht in Claude Code, dan dient Claude de claim in via je browser en zet het claimnummer hier.</p>
                    <div className="flex flex-wrap gap-2">
                      <a href={`/api/admin/parcel-claims/${c.id}/dossier`} className={PILL_BTN_SM}><Download className="size-3.5" /> Claimdossier</a>
                      <a href="https://www.xcover.com/account" target="_blank" rel="noopener noreferrer" className={PILL_BTN_SM}><ExternalLink className="size-3.5" /> XCover openen</a>
                      <CopyCommandButton command={`/xcover-claim ${c.reference}`} />
                    </div>
                    {c.insuranceFiledAt && <p className="text-xs text-muted-foreground">Ingediend op {fmt(c.insuranceFiledAt)}</p>}
                    <InsuranceClaimForm id={c.id} status={c.insuranceStatus} claimRef={c.insuranceRef ?? ""} paid={c.insurancePaid} statuses={INSURANCE_STATUSES.map((v) => ({ value: v, label: INSURANCE_STATUS[v].label }))} />
                  </div>
                )}
              </DashboardSection>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
