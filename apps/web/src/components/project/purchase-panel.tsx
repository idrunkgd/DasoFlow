"use client";

import { ShoppingCart, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useRef } from "react";
import { deletePurchases } from "@/lib/client/commands";
import { purchaseNodeId, useProject } from "@/lib/client/store";
import { PURCHASE_STATUS, type PurchaseFields } from "@/lib/model";
import { effectiveAmount, formatMoney, installmentLines, summarizePurchases } from "@/lib/purchases";
import { cn } from "@/lib/utils";
import { CommitInput } from "./task-panel";
import { InstallmentsEditor } from "./installments-editor";

function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="block space-y-1">
      <span className="text-[11.5px] text-muted">{label}</span>
      {children}
      {hint && <span className="block text-[11px] text-muted">{hint}</span>}
    </label>
  );
}

/** Fiche d'un achat : libellé, montant, date de dépense, fournisseur, référence, statut, tâche de rattachement. */
export function PurchasePanel() {
  const openId = useProject((s) => s.openPurchaseId);
  const openPurchase = useProject((s) => s.openPurchase);
  const snap = useProject((s) => s.snap)!;
  const dispatch = useProject((s) => s.dispatch);
  const canPlan = useProject((s) => s.caps.includes("plan"));
  const nameRef = useRef<HTMLInputElement>(null);
  const p = snap.purchases.find((x) => x.id === openId);

  const close = () => {
    openPurchase(null);
    document.querySelector<HTMLElement>("[data-mindmap-canvas]")?.focus();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && openId && !(e.target as HTMLElement)?.closest?.("input,textarea,select")) close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openId]);

  // Nouvel achat sans libellé : le curseur va directement dans le libellé.
  useEffect(() => {
    if (p && !p.name) requestAnimationFrame(() => nameRef.current?.focus());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openId]);

  const suppliers = useMemo(() => [...new Set(snap.purchases.map((x) => x.supplier).filter(Boolean))].sort(), [snap.purchases]);
  const summary = useMemo(() => summarizePurchases(snap.purchases, snap.project.purchaseBudget), [snap.purchases, snap.project.purchaseBudget]);
  const parents = useMemo(() => [...snap.tasks].sort((a, b) => a.wbs.localeCompare(b.wbs, undefined, { numeric: true })), [snap.tasks]);

  if (!openId || !p) return null;
  const update = (patch: Partial<PurchaseFields>) => dispatch([{ op: "purchase.update", id: p.id, patch }], { label: "Modifier l'achat" });
  const cur = snap.project.currency;
  const parent = snap.tasks.find((t) => t.id === p.taskId);

  return (
    <aside className="no-print w-[360px] shrink-0 border-l border-line bg-surface flex flex-col animate-in" aria-label="Détail de l'achat">
      <div className="h-10 flex items-center gap-2 px-3 border-b border-line">
        <ShoppingCart className="size-4 text-brand" />
        <span className="font-semibold text-[13px]">Achat</span>
        <span className="text-[11.5px] text-muted truncate">
          {parent ? `sous ${parent.wbs} ${parent.name}` : "au niveau du projet"}
        </span>
        <button className="btn-icon ml-auto" onClick={close} title="Fermer (Échap)">
          <X className="size-4" />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto scroll-thin p-3 space-y-3" data-form-scope>
        <Field label="Libellé">
          <CommitInput advance inputRef={nameRef} value={p.name} disabled={!canPlan} onCommit={(name) => update({ name })} placeholder="Ex. Robot ABB IRB 1300, armoire électrique…" className="w-full h-9 text-[14px] font-medium" />
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label={`Montant total HT (${cur === "EUR" ? "€" : cur})`}>
            <CommitInput
              advance
              type="number"
              value={p.amount ? String(p.amount) : ""}
              disabled={!canPlan}
              placeholder="0"
              className="w-full tabular text-right"
              onCommit={(v) => {
                const n = Number(v.replace(",", ".").replace(/\s/g, ""));
                if (Number.isFinite(n)) update({ amount: n });
              }}
            />
          </Field>
          <Field label="Date de dépense" hint={p.installments?.length ? "Sert à la part non répartie" : undefined}>
            <input type="date" className="input w-full" disabled={!canPlan} value={p.date ?? ""} onChange={(e) => update({ date: e.target.value || null })} />
          </Field>
        </div>
        <Field label="Fournisseur">
          <CommitInput advance value={p.supplier} disabled={!canPlan} onCommit={(supplier) => update({ supplier })} placeholder="Ex. ABB, Rexel, Atelier partenaire…" className="w-full" list="df-suppliers" />
          <datalist id="df-suppliers">
            {suppliers.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </Field>
        <Field label="Référence" hint="N° de commande, de devis ou de facture">
          <CommitInput advance value={p.reference} disabled={!canPlan} onCommit={(reference) => update({ reference })} placeholder="Ex. PO-2027-014" className="w-full font-mono text-[12.5px]" />
        </Field>
        <Field label="Statut">
          <div className="flex flex-wrap gap-1" role="radiogroup" aria-label="Statut de l'achat">
            {PURCHASE_STATUS.map((s) => (
              <button
                key={s.v}
                type="button"
                role="radio"
                aria-checked={p.status === s.v}
                disabled={!canPlan}
                className={cn("chip h-7 px-2.5 border text-[12px]", p.status === s.v ? "text-white border-transparent" : "border-line text-fg-2 hover:bg-surface-2")}
                style={p.status === s.v ? { background: s.color } : undefined}
                onClick={() => update({ status: s.v })}
              >
                {s.label}
              </button>
            ))}
          </div>
        </Field>
        {p.status === "CANCELLED" && (
          <p className="text-[11.5px] rounded-md px-2 py-1.5 bg-danger/10 text-danger leading-snug" data-cancelled-note>
            Achat annulé : il reste visible mais n&apos;est plus compté dans le budget, les totaux ni la trésorerie
            {installmentLines(p).some((l) => l.invoiced) ? `, sauf les tranches déjà facturées (${formatMoney(effectiveAmount(p), cur)})` : ""}. Choisissez un autre statut pour le rétablir.
          </p>
        )}
        <InstallmentsEditor p={p} currency={cur} disabled={!canPlan} onChange={(installments, label) => dispatch([{ op: "purchase.update", id: p.id, patch: { installments } }], { label })} />
        <Field label="Rattaché à" hint="La dépense est liée à son niveau supérieur dans le Mind Map. Vous pouvez aussi glisser le nœud sur une autre tâche.">
          <select
            className="input w-full"
            disabled={!canPlan}
            value={p.taskId ?? ""}
            onChange={(e) => {
              update({ taskId: e.target.value || null });
              useProject.getState().select([purchaseNodeId(p.id)], purchaseNodeId(p.id));
            }}
          >
            <option value="">Projet (racine)</option>
            {parents.map((t) => (
              <option key={t.id} value={t.id}>
                {"  ".repeat(Math.max(0, t.outlineLevel - 1))}
                {t.wbs} {t.name || "Sans nom"}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Notes">
          <NotesArea value={p.notes} disabled={!canPlan} onCommit={(notes) => update({ notes })} />
        </Field>

        <div className="rounded-md bg-surface-2 p-2.5 text-[12px] space-y-1">
          <div className="flex justify-between">
            <span className="text-muted">Total des achats du projet</span>
            <span className="font-semibold tabular">{formatMoney(summary.total, cur)}</span>
          </div>
          {summary.budget !== null ? (
            <>
              <div className="flex justify-between">
                <span className="text-muted">Budget achats</span>
                <span className="tabular">{formatMoney(summary.budget, cur)}</span>
              </div>
              <div className={cn("flex justify-between font-medium", summary.overBudget ? "text-danger" : "text-success")}>
                <span>{summary.overBudget ? "Dépassement" : "Reste disponible"}</span>
                <span className="tabular">{formatMoney(Math.abs(summary.remaining!), cur)}</span>
              </div>
            </>
          ) : (
            <p className="text-muted">Définissez le budget achats dans l&apos;onglet Achats pour suivre le reste disponible.</p>
          )}
        </div>

        <div className="flex items-center justify-between pt-1">
          {canPlan ? (
            <button type="button" className="btn-ghost text-danger" onClick={() => deletePurchases([p.id])}>
              <Trash2 className="size-3.5" /> Supprimer
            </button>
          ) : (
            <span />
          )}
          <button type="button" className="btn-primary" onClick={close}>
            Terminé
          </button>
        </div>
      </div>
    </aside>
  );
}

function NotesArea({ value, onCommit, disabled }: { value: string; onCommit: (v: string) => void; disabled?: boolean }) {
  return (
    <textarea
      key={value}
      className="input w-full min-h-[64px] py-1.5"
      defaultValue={value}
      disabled={disabled}
      placeholder="Conditions, délai de livraison, contact…"
      onBlur={(e) => e.target.value !== value && onCommit(e.target.value)}
    />
  );
}
