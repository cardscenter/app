"use client";

import { useState, useTransition } from "react";
import { useRouter } from "@/i18n/navigation";
import { toast } from "sonner";
import { Check, ChevronDown, Copy, RefreshCw, Trash2 } from "lucide-react";
import { buttonVariants } from "@/components/ui/button-variants";
import { INPUT, LABEL, PILL_BTN_SM, SELECT, TABLE_CELL, TABLE_HEAD } from "@/components/ploy/tile-styles";
import { cn } from "@/lib/utils";
import { Callout } from "@/components/dashboard/ui/callout";
import { payoutClipboardText, payoutLines, type PayoutSpecLike } from "@/lib/webshop/margin-config";
import {
  deleteCardmarketEntry,
  deleteMarginPurchase,
  saveCardmarketEntry,
  saveMarginPurchase,
  syncPayoutsAction,
} from "@/actions/admin/webshop-margin";
import type { CardmarketPeriod } from "@/lib/webshop/margin-config";

const eur = (n: number) => new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR" }).format(n);
const eurPlain = (n: number) => new Intl.NumberFormat("nl-NL", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
const dateNl = (iso: string) =>
  new Intl.DateTimeFormat("nl-NL", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T12:00:00Z`));

/** Uitbetalingen bijwerken uit Shopify; loopt zelf door tot alles berekend is (elke ronde ~45 s). */
export function SyncPayoutsButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  async function run() {
    setBusy(true);
    let updated = 0;
    for (let round = 0; round < 40; round++) {
      setProgress(updated ? `${updated} bijgewerkt…` : "Bezig…");
      const r = await syncPayoutsAction();
      if ("error" in r && r.error) { toast.error(r.error); break; }
      if (!("success" in r)) break;
      updated += r.updated;
      if (r.remaining <= 0 || r.updated === 0) {
        toast.success(updated ? `${updated} uitbetaling${updated === 1 ? "" : "en"} bijgewerkt` : "Alles was al bijgewerkt");
        break;
      }
    }
    setBusy(false);
    setProgress(null);
    router.refresh();
  }
  return (
    <button type="button" disabled={busy} onClick={run} className={cn(buttonVariants(), "gap-2")}>
      <RefreshCw className={cn("size-4", busy && "animate-spin")} />
      {progress ?? "Uitbetalingen bijwerken"}
    </button>
  );
}

/** Tabel met uitbetalingen; per rij uitklappen en de verdeling kopiëren voor Jortt. */
export function PayoutTable({ rows }: { rows: (PayoutSpecLike & { id: string; status: string; partialOrders: number })[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  async function copy(r: PayoutSpecLike & { id: string }) {
    const text = payoutClipboardText(r, eurPlain);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(r.id);
      setTimeout(() => setCopied(null), 1800);
    } catch {
      toast.error("Kopiëren lukte niet; selecteer de bedragen handmatig.");
    }
  }
  return (
    <div className="relative overflow-x-auto">
      <table className="w-full text-sm">
        <thead className={cn(TABLE_HEAD, "bg-[var(--background)]")}>
          <tr>
            <th className={TABLE_CELL}>Uitbetaald</th>
            <th className={cn(TABLE_CELL, "text-right")}>Op de bank</th>
            <th className={cn(TABLE_CELL, "text-right")}>Margekaarten</th>
            <th className={cn(TABLE_CELL, "text-right")}>21%-producten</th>
            <th className={cn(TABLE_CELL, "text-right")}>Verzending</th>
            <th className={cn(TABLE_CELL, "text-right")}>Terug</th>
            <th className={cn(TABLE_CELL, "text-right")}>Kosten</th>
            <th className={TABLE_CELL}><span className="sr-only">Acties</span></th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map((r) => {
            const refunds = r.refundMarge + r.refundNormaal + r.refundShip;
            const costs = r.fees + r.adjust + r.other;
            const isOpen = open === r.id;
            return [
              <tr key={r.id} className="tabular-nums">
                <td className="whitespace-nowrap px-4 py-3 font-semibold">
                  {dateNl(r.date)}
                  {r.status !== "paid" && <span className="ml-2 text-xs font-normal text-muted-foreground">({r.status})</span>}
                </td>
                <td className="px-4 py-3 text-right font-semibold">{eur(r.amount)}</td>
                <td className="px-4 py-3 text-right">{eur(r.marge)}</td>
                <td className="px-4 py-3 text-right">{eur(r.normaal)}</td>
                <td className="px-4 py-3 text-right">{eur(r.ship)}</td>
                <td className="px-4 py-3 text-right text-muted-foreground">{refunds ? eur(refunds) : "-"}</td>
                <td className="px-4 py-3 text-right text-muted-foreground">{eur(costs)}</td>
                <td className="px-4 py-3">
                  <div className="flex justify-end gap-1.5">
                    <button type="button" onClick={() => copy(r)} className={PILL_BTN_SM} aria-label={`Verdeling van ${dateNl(r.date)} kopiëren`}>
                      {copied === r.id ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                      {copied === r.id ? "Gekopieerd" : "Kopieer"}
                    </button>
                    <button type="button" onClick={() => setOpen(isOpen ? null : r.id)} className={PILL_BTN_SM} aria-expanded={isOpen} aria-label="Details">
                      <ChevronDown className={cn("size-3.5 transition-transform", isOpen && "rotate-180")} />
                    </button>
                  </div>
                </td>
              </tr>,
              isOpen ? (
                <tr key={`${r.id}-d`} className="bg-[var(--background)]/60">
                  <td colSpan={8} className="px-4 py-3">
                    <dl className="grid max-w-xl gap-1 text-sm tabular-nums">
                      {payoutLines(r).map((l) => (
                        <div key={l.key} className="flex justify-between gap-4">
                          <dt>{l.label}</dt>
                          <dd className="font-medium">{eur(l.amount)}</dd>
                        </div>
                      ))}
                      <div className="mt-1 flex justify-between gap-4 border-t border-border pt-1 font-semibold">
                        <dt>Totaal = bedrag op de bank</dt>
                        <dd>{eur(r.amount)}</dd>
                      </div>
                    </dl>
                    {r.partialOrders > 0 && (
                      <p className="mt-2 text-xs text-muted-foreground">
                        Bij {r.partialOrders} bestelling{r.partialOrders === 1 ? "" : "en"} week het betaalde bedrag af van de orderwaarde (bijvoorbeeld cadeaubon of korting op de hele order); dat bedrag is naar verhouding verdeeld.
                      </p>
                    )}
                  </td>
                </tr>
              ) : null,
            ];
          })}
        </tbody>
      </table>
    </div>
  );
}

type EntryRow = { id: string; date: string; kind: string; amount: number };
type OpenPeriod = { since: string | null; balance: number | null; deposits: number; count: number };

/**
 * Cardmarket als losse regels: een saldo op een datum (bijv. elke 1e van de maand) en elke storting vanaf de bank.
 * Tussen twee saldo's rekent de pagina de inkoop uit.
 */
export function CardmarketLedger({ entries, periods, open, defaultDate }: { entries: EntryRow[]; periods: CardmarketPeriod[]; open: OpenPeriod; defaultDate: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [form, setForm] = useState({ date: defaultDate, kind: entries.some((e) => e.kind === "BALANCE") ? "DEPOSIT" : "BALANCE", amount: "" });
  const [showAll, setShowAll] = useState(false);
  function submit(e: React.FormEvent) {
    e.preventDefault();
    start(async () => {
      const r = await saveCardmarketEntry({ ...form, amount: form.amount.replace(",", ".") });
      if ("error" in r && r.error) return void toast.error(r.error);
      toast.success(form.kind === "BALANCE" ? "Saldo opgeslagen" : "Storting opgeslagen");
      setForm({ ...form, amount: "" });
      router.refresh();
    });
  }
  function remove(id: string) {
    start(async () => {
      const r = await deleteCardmarketEntry(id);
      if ("error" in r && r.error) return void toast.error(r.error);
      router.refresh();
    });
  }
  const visible = showAll ? entries : entries.slice(0, 8);
  return (
    <div className="space-y-5">
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[170px_160px_160px_auto] lg:items-end">
        <div>
          <label htmlFor="cm-date" className={LABEL}>Datum</label>
          <input id="cm-date" type="date" required value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} className={INPUT} />
        </div>
        <div>
          <label htmlFor="cm-kind" className={LABEL}>Soort</label>
          <select id="cm-kind" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })} className={SELECT}>
            <option value="BALANCE">Saldo</option>
            <option value="DEPOSIT">Storting</option>
          </select>
        </div>
        <div>
          <label htmlFor="cm-amount" className={LABEL}>Bedrag</label>
          <input id="cm-amount" inputMode="decimal" required placeholder="0,00" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} className={INPUT} />
        </div>
        <button type="submit" disabled={pending} className={cn(buttonVariants(), "justify-self-start")}>Opslaan</button>
      </form>
      <p className="text-xs text-muted-foreground">Stort je op dezelfde dag als je het saldo invult, vul dan het saldo van vóór de storting in.</p>

      {open.since && (
        <Callout tone="blue" title={`Lopende periode sinds ${dateNl(open.since)}`}>
          Saldo toen {eur(open.balance ?? 0)}, sindsdien {open.count} storting{open.count === 1 ? "" : "en"} ({eur(open.deposits)}). De inkoop van deze periode verschijnt zodra je het volgende saldo invult.
        </Callout>
      )}
      {!open.since && entries.length > 0 && (
        <Callout tone="yellow" title="Nog geen saldo ingevuld">Vul een saldo in; vanaf het tweede saldo rekent de pagina de inkoop uit.</Callout>
      )}

      {periods.length > 0 && (
        <div className="relative overflow-x-auto">
          <table className="w-full text-sm tabular-nums">
            <thead className={cn(TABLE_HEAD, "bg-[var(--background)]")}>
              <tr>
                <th className={TABLE_CELL}>Periode</th>
                <th className={cn(TABLE_CELL, "text-right")}>Saldo begin</th>
                <th className={cn(TABLE_CELL, "text-right")}>Gestort</th>
                <th className={cn(TABLE_CELL, "text-right")}>Saldo eind</th>
                <th className={cn(TABLE_CELL, "text-right")}>Inkoop</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {[...periods].reverse().map((p) => (
                <tr key={`${p.from}-${p.to}`}>
                  <td className="whitespace-nowrap px-4 py-3 font-semibold">{dateNl(p.from)} tot {dateNl(p.to)}</td>
                  <td className="px-4 py-3 text-right text-muted-foreground">{eur(p.startBalance)}</td>
                  <td className="px-4 py-3 text-right">{eur(p.deposits)}</td>
                  <td className="px-4 py-3 text-right text-muted-foreground">{eur(p.endBalance)}</td>
                  <td className={cn("px-4 py-3 text-right font-semibold", p.purchases < 0 && "text-destructive")}>{eur(p.purchases)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {entries.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold">Ingevoerde regels</h3>
          <ul className="divide-y divide-border rounded-[10px] border border-border">
            {visible.map((e) => (
              <li key={e.id} className="flex items-center justify-between gap-3 px-4 py-2 text-sm tabular-nums">
                <span className="w-28 shrink-0 text-muted-foreground">{dateNl(e.date)}</span>
                <span className="flex-1">{e.kind === "BALANCE" ? "Saldo" : "Storting"}</span>
                <span className="font-semibold">{eur(e.amount)}</span>
                <button type="button" onClick={() => remove(e.id)} disabled={pending} className={PILL_BTN_SM} aria-label="Regel verwijderen">
                  <Trash2 className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
          {entries.length > 8 && (
            <button type="button" onClick={() => setShowAll(!showAll)} className={PILL_BTN_SM}>
              {showAll ? "Minder tonen" : `Alle ${entries.length} regels tonen`}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

type PurchaseRow = { id: string; date: string; source: string; description: string; amount: number };

/** Overige inkoop van margegoederen (collecties in de winkel e.d.), per inkoopbon. */
export function MarginPurchases({ rows, defaultDate }: { rows: PurchaseRow[]; defaultDate: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [form, setForm] = useState({ date: defaultDate, source: "COLLECTION", description: "", amount: "" });
  function submit(e: React.FormEvent) {
    e.preventDefault();
    start(async () => {
      const r = await saveMarginPurchase({ ...form, amount: form.amount.replace(",", ".") });
      if ("error" in r && r.error) return void toast.error(r.error);
      toast.success("Inkoop opgeslagen");
      setForm({ ...form, description: "", amount: "" });
      router.refresh();
    });
  }
  function remove(id: string) {
    start(async () => {
      const r = await deleteMarginPurchase(id);
      if ("error" in r && r.error) return void toast.error(r.error);
      router.refresh();
    });
  }
  return (
    <div className="space-y-5">
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[150px_170px_1fr_140px_auto] lg:items-end">
        <div>
          <label htmlFor="mp-date" className={LABEL}>Datum</label>
          <input id="mp-date" type="date" required value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} className={INPUT} />
        </div>
        <div>
          <label htmlFor="mp-source" className={LABEL}>Soort</label>
          <select id="mp-source" value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value })} className={SELECT}>
            <option value="COLLECTION">Collectie</option>
            <option value="OTHER">Anders</option>
          </select>
        </div>
        <div>
          <label htmlFor="mp-desc" className={LABEL}>Omschrijving</label>
          <input id="mp-desc" required placeholder="Bijv. collectie 700 kaarten, inkoopbon 12" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className={INPUT} />
        </div>
        <div>
          <label htmlFor="mp-amount" className={LABEL}>Bedrag</label>
          <input id="mp-amount" inputMode="decimal" required placeholder="0,00" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} className={INPUT} />
        </div>
        <button type="submit" disabled={pending} className={cn(buttonVariants(), "justify-self-start")}>Toevoegen</button>
      </form>
      {rows.length > 0 && (
        <div className="relative overflow-x-auto">
          <table className="w-full text-sm tabular-nums">
            <thead className={cn(TABLE_HEAD, "bg-[var(--background)]")}>
              <tr>
                <th className={TABLE_CELL}>Datum</th>
                <th className={TABLE_CELL}>Soort</th>
                <th className={TABLE_CELL}>Omschrijving</th>
                <th className={cn(TABLE_CELL, "text-right")}>Bedrag</th>
                <th className={TABLE_CELL}><span className="sr-only">Acties</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="whitespace-nowrap px-4 py-3">{dateNl(r.date)}</td>
                  <td className="px-4 py-3 text-muted-foreground">{r.source === "COLLECTION" ? "Collectie" : "Anders"}</td>
                  <td className="px-4 py-3">{r.description}</td>
                  <td className="px-4 py-3 text-right font-semibold">{eur(r.amount)}</td>
                  <td className="px-4 py-3 text-right">
                    <button type="button" onClick={() => remove(r.id)} disabled={pending} className={PILL_BTN_SM} aria-label="Verwijderen">
                      <Trash2 className="size-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
