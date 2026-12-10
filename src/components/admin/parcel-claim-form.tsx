"use client";

import { useState, useTransition } from "react";
import { Copy, Mail, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { useRouter } from "@/i18n/navigation";
import { refreshParcelClaim, resendParcelClaimMail, saveParcelClaimInsurance, updateParcelClaim } from "@/actions/admin/parcel-claims";
import { INPUT, LABEL, PILL_BTN_SM, PILL_RED, SELECT, TEXTAREA } from "@/components/ploy/tile-styles";

type Result = { success: true; note?: string } | { error: string };

function useAction() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<Result>, done: string, after?: (note?: string) => void) =>
    start(async () => {
      try {
        const r = await fn();
        if ("error" in r) toast.error(r.error);
        else { toast.success(done); after?.(r.note); }
      } catch { toast.error("Er ging iets mis. Probeer het opnieuw."); }
      router.refresh();
    });
  return { pending, run };
}

export function ParcelClaimForm({ id, status, note, statuses, language }: { id: string; status: string; note: string; statuses: { value: string; label: string }[]; language: string }) {
  const { pending, run } = useAction();
  const [s, setS] = useState(status);
  const [n, setN] = useState(note);
  const [m, setM] = useState("");
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); run(() => updateParcelClaim({ id, status: s, note: n, message: m }), m.trim() ? "Opgeslagen en gemaild" : "Opgeslagen", (saved) => { setM(""); setN(saved ?? n); }); }}>
      <div>
        <label htmlFor="claim-status" className={LABEL}>Status</label>
        <select id="claim-status" value={s} onChange={(e) => setS(e.target.value)} className={SELECT}>
          {statuses.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor="claim-note" className={LABEL}>Notitie (alleen voor jullie)</label>
        <textarea id="claim-note" value={n} onChange={(e) => setN(e.target.value)} maxLength={5000} rows={5} className={TEXTAREA} />
      </div>
      <div>
        <label htmlFor="claim-message" className={LABEL}>Bericht aan de klant (optioneel)</label>
        <textarea id="claim-message" value={m} onChange={(e) => setM(e.target.value)} maxLength={3000} rows={5} className={TEXTAREA} />
        <p className="mt-1 text-xs text-muted-foreground">Taal van de klant: {language}. De aanhef en het kenmerk staan al in de mail. Leeg laten = geen mail.</p>
      </div>
      <button type="submit" disabled={pending} className={`${PILL_RED} w-full disabled:opacity-50`}>{pending ? "Bezig..." : m.trim() ? "Opslaan en mailen" : "Opslaan"}</button>
    </form>
  );
}

export function RefreshTrackingButton({ id }: { id: string }) {
  const { pending, run } = useAction();
  return (
    <button type="button" disabled={pending} onClick={() => run(() => refreshParcelClaim(id), "Tracking is bijgewerkt")} className={`${PILL_BTN_SM} disabled:opacity-50`}>
      <RefreshCw className={`size-3.5 ${pending ? "animate-spin" : ""}`} /> Ververs
    </button>
  );
}

export function ResendMailButton({ id }: { id: string }) {
  const { pending, run } = useAction();
  return (
    <button type="button" disabled={pending} onClick={() => run(() => resendParcelClaimMail(id), "De bevestiging is verstuurd")} className={`${PILL_BTN_SM} disabled:opacity-50`}>
      <Mail className="size-3.5" /> Bevestiging opnieuw mailen
    </button>
  );
}

export function InsuranceClaimForm({ id, status, claimRef, paid, statuses }: { id: string; status: string | null; claimRef: string; paid: number | null; statuses: { value: string; label: string }[] }) {
  const { pending, run } = useAction();
  const [s, setS] = useState(status ?? "");
  const [r, setR] = useState(claimRef);
  const [p, setP] = useState(paid == null ? "" : String(paid).replace(".", ","));
  const amount = p.trim() ? Number(p.replace(",", ".")) : null;
  return (
    <form className="space-y-4" onSubmit={(e) => {
      e.preventDefault();
      if (amount != null && !Number.isFinite(amount)) { toast.error("Vul een bedrag in, bijvoorbeeld 34,50"); return; }
      run(() => saveParcelClaimInsurance({ id, status: s || null, ref: r, paid: amount }), "Claim opgeslagen");
    }}>
      <div className="grid gap-4">
        <div>
          <label htmlFor="ins-status" className={LABEL}>Stand van de claim</label>
          <select id="ins-status" value={s} onChange={(e) => setS(e.target.value)} className={SELECT}>
            <option value="">Nog niet ingediend</option>
            {statuses.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="ins-ref" className={LABEL}>Claimnummer XCover</label>
          <input id="ins-ref" value={r} onChange={(e) => setR(e.target.value)} maxLength={80} className={INPUT} />
        </div>
        <div>
          <label htmlFor="ins-paid" className={LABEL}>Uitgekeerd bedrag (euro)</label>
          <input id="ins-paid" value={p} onChange={(e) => setP(e.target.value)} inputMode="decimal" maxLength={12} className={INPUT} />
        </div>
      </div>
      <button type="submit" disabled={pending} className={`${PILL_BTN_SM} disabled:opacity-50`}>{pending ? "Bezig..." : "Claim opslaan"}</button>
    </form>
  );
}

export function CopyCommandButton({ command }: { command: string }) {
  return (
    <button type="button" onClick={() => navigator.clipboard.writeText(command).then(() => toast.success("Gekopieerd. Plak het in Claude Code."), () => toast.error("Kopiëren lukte niet"))} className={PILL_BTN_SM}>
      <Copy className="size-3.5" /> Kopieer opdracht voor Claude
    </button>
  );
}
