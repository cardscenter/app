"use client";

import { useState, useTransition } from "react";
import { useRouter } from "@/i18n/navigation";
import { toast } from "sonner";
import { Check, ChevronDown, Copy, RefreshCw, Trash2 } from "lucide-react";
import { buttonVariants } from "@/components/ui/button-variants";
import { INPUT, LABEL, PILL_BTN_SM, SELECT, TABLE_CELL, TABLE_HEAD } from "@/components/ploy/tile-styles";
import { cn } from "@/lib/utils";
import { payoutClipboardText, payoutLines, type PayoutSpecLike } from "@/lib/webshop/margin-config";
import {
  deleteCardmarketMonth,
  deleteMarginPurchase,
  saveCardmarketMonth,
  saveMarginPurchase,
  syncPayoutsAction,
} from "@/actions/admin/webshop-margin";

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
    <div className="overflow-x-auto">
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

type MonthRow = { month: string; deposits: number; endBalance: number; startBalance: number | null; begin: number; purchases: number; note: string | null };

/** Cardmarket per maand: overgemaakt + eindsaldo; de inkoop rekent de pagina uit. */
export function CardmarketMonths({ rows, defaultMonth, hasEarlier }: { rows: MonthRow[]; defaultMonth: string; hasEarlier: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [form, setForm] = useState({ month: defaultMonth, deposits: "", endBalance: "", startBalance: "", note: "" });
  const isFirst = !hasEarlier && !rows.some((r) => r.month < form.month);
  function submit(e: React.FormEvent) {
    e.preventDefault();
    start(async () => {
      const r = await saveCardmarketMonth({ ...form, deposits: form.deposits.replace(",", "."), endBalance: form.endBalance.replace(",", "."), startBalance: form.startBalance.replace(",", ".") });
      if ("error" in r && r.error) return void toast.error(r.error);
      toast.success("Maand opgeslagen");
      setForm({ ...form, deposits: "", endBalance: "", startBalance: "", note: "" });
      router.refresh();
    });
  }
  function remove(month: string) {
    start(async () => {
      const r = await deleteCardmarketMonth(month);
      if ("error" in r && r.error) return void toast.error(r.error);
      router.refresh();
    });
  }
  return (
    <div className="space-y-5">
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 lg:items-end">
        <div>
          <label htmlFor="cm-month" className={LABEL}>Maand</label>
          <input id="cm-month" type="month" required value={form.month} onChange={(e) => setForm({ ...form, month: e.target.value })} className={INPUT} />
        </div>
        <div>
          <label htmlFor="cm-dep" className={LABEL}>Overgemaakt naar Cardmarket</label>
          <input id="cm-dep" inputMode="decimal" required placeholder="0,00" value={form.deposits} onChange={(e) => setForm({ ...form, deposits: e.target.value })} className={INPUT} />
        </div>
        <div>
          <label htmlFor="cm-end" className={LABEL}>Saldo eind van de maand</label>
          <input id="cm-end" inputMode="decimal" required placeholder="0,00" value={form.endBalance} onChange={(e) => setForm({ ...form, endBalance: e.target.value })} className={INPUT} />
        </div>
        <div>
          <label htmlFor="cm-start" className={LABEL}>Saldo begin van de maand</label>
          <input
            id="cm-start"
            inputMode="decimal"
            placeholder={isFirst ? "0,00" : "uit vorige maand"}
            disabled={!isFirst}
            value={isFirst ? form.startBalance : ""}
            onChange={(e) => setForm({ ...form, startBalance: e.target.value })}
            className={cn(INPUT, !isFirst && "opacity-60")}
          />
        </div>
        <button type="submit" disabled={pending} className={buttonVariants()}>Opslaan</button>
      </form>
      {rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm tabular-nums">
            <thead className={cn(TABLE_HEAD, "bg-[var(--background)]")}>
              <tr>
                <th className={TABLE_CELL}>Maand</th>
                <th className={cn(TABLE_CELL, "text-right")}>Beginsaldo</th>
                <th className={cn(TABLE_CELL, "text-right")}>Overgemaakt</th>
                <th className={cn(TABLE_CELL, "text-right")}>Eindsaldo</th>
                <th className={cn(TABLE_CELL, "text-right")}>Inkoop</th>
                <th className={TABLE_CELL}><span className="sr-only">Acties</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((r) => (
                <tr key={r.month}>
                  <td className="px-4 py-3 font-semibold">{new Intl.DateTimeFormat("nl-NL", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${r.month}-15T12:00:00Z`))}</td>
                  <td className="px-4 py-3 text-right text-muted-foreground">{eur(r.begin)}</td>
                  <td className="px-4 py-3 text-right">{eur(r.deposits)}</td>
                  <td className="px-4 py-3 text-right">{eur(r.endBalance)}</td>
                  <td className={cn("px-4 py-3 text-right font-semibold", r.purchases < 0 && "text-destructive")}>{eur(r.purchases)}</td>
                  <td className="px-4 py-3 text-right">
                    <button type="button" onClick={() => remove(r.month)} disabled={pending} className={PILL_BTN_SM} aria-label={`${r.month} verwijderen`}>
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
        <button type="submit" disabled={pending} className={buttonVariants()}>Toevoegen</button>
      </form>
      {rows.length > 0 && (
        <div className="overflow-x-auto">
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
