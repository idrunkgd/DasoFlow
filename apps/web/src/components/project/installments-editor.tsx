"use client";

import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { PurchaseDTO, PurchaseInstallment } from "@/lib/model";
import { newId } from "@/lib/ops";
import { formatMoney, installmentLines, unallocatedPercent } from "@/lib/purchases";
import { cn } from "@/lib/utils";

const PRESETS: { label: string; parts: [string, number][] }[] = [
  { label: "30 / 70", parts: [["Acompte à la commande", 30], ["Solde à la livraison", 70]] },
  { label: "30 / 40 / 30", parts: [["Acompte à la commande", 30], ["À la livraison", 40], ["Solde à la réception", 30]] },
  { label: "40 / 50 / 10", parts: [["Acompte à la commande", 40], ["À la livraison", 50], ["Retenue de garantie", 10]] },
];

const num = (v: string) => Number(v.replace(",", ".").replace(/\s/g, ""));
const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Tranches de facturation d'un achat : chaque tranche est un pourcentage du montant total de l'offre
 * (le montant se calcule), avec sa date de sortie et une case « facturée ».
 */
export function InstallmentsEditor({ p, currency, disabled, onChange }: { p: PurchaseDTO; currency: string; disabled: boolean; onChange: (list: PurchaseInstallment[], label: string) => void }) {
  const list = p.installments ?? [];
  const lines = installmentLines(p);
  const rest = unallocatedPercent(p);
  const money = (n: number) => formatMoney(n, currency);

  const set = (next: PurchaseInstallment[], label: string) => onChange(next, label);
  const patch = (id: string, change: Partial<PurchaseInstallment>, label = "Modifier la tranche") => {
    if (change.percent !== undefined) {
      const others = list.filter((i) => i.id !== id).reduce((s, i) => s + i.percent, 0);
      const max = round2(100 - others);
      if (change.percent > max + 0.004) {
        toast.warning(`Ramené à ${String(max).replace(".", ",")} % : le total des tranches ne peut pas dépasser 100 %`);
        change.percent = Math.max(0, max);
      }
    }
    set(
      list.map((i) => (i.id === id ? { ...i, ...change } : i)),
      label,
    );
  };
  const add = () => {
    const percent = list.length ? Math.max(0, rest) : 100;
    set([...list, { id: newId(), label: list.length ? `Tranche ${list.length + 1}` : "Acompte à la commande", percent, date: null, invoiced: false }], "Ajouter une tranche");
  };

  return (
    <div className="space-y-1.5" aria-label="Tranches de facturation" role="group">
      <div className="flex items-center gap-1.5">
        <span className="text-[11.5px] text-muted flex-1">Tranches de facturation</span>
        {!disabled && list.length === 0 && (
          <span className="flex gap-1">
            {PRESETS.map((pr) => (
              <button
                key={pr.label}
                type="button"
                className="chip h-6 px-1.5 border border-line text-[11px] text-fg-2 hover:bg-surface-2 tabular"
                title={pr.parts.map(([l, v]) => `${v} % ${l.toLowerCase()}`).join(", ")}
                onClick={() => set(pr.parts.map(([label, percent]) => ({ id: newId(), label, percent, date: null, invoiced: false })), `Tranches ${pr.label}`)}
              >
                {pr.label}
              </button>
            ))}
          </span>
        )}
      </div>

      {list.length === 0 ? (
        <p className="text-[11.5px] text-muted leading-snug">Aucune tranche : tout le montant sort à la date de dépense. Choisissez un modèle ci-dessus ou ajoutez des tranches.</p>
      ) : (
        <ul className="space-y-1.5">
          {lines.map((l, idx) => (
            <li key={l.id} className={cn("rounded-md border border-line p-1.5 space-y-1", l.invoiced && "bg-surface-2")} data-installment>
              <div className="flex items-center gap-1">
                <input
                  className="input h-7 flex-1 min-w-0 text-[12.5px]"
                  defaultValue={l.label}
                  key={`${l.id}-label-${l.label}`}
                  disabled={disabled}
                  placeholder={`Tranche ${idx + 1}`}
                  aria-label={`Libellé de la tranche ${idx + 1}`}
                  onBlur={(e) => e.target.value !== l.label && patch(l.id, { label: e.target.value })}
                  onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                />
                {!disabled && (
                  <button type="button" className="btn-icon size-7 hover:text-danger" onClick={() => set(list.filter((i) => i.id !== l.id), "Supprimer la tranche")} aria-label={`Supprimer la tranche ${idx + 1}`} title="Supprimer la tranche">
                    <Trash2 className="size-3.5" />
                  </button>
                )}
              </div>
              <div className="grid grid-cols-[64px_1fr_118px] gap-1 items-center">
                <span className="relative">
                  <input
                    className="input h-7 w-full pr-5 text-right tabular text-[12.5px]"
                    inputMode="decimal"
                    defaultValue={String(l.percent).replace(".", ",")}
                    key={`${l.id}-pct-${l.percent}`}
                    disabled={disabled}
                    aria-label={`Pourcentage de la tranche ${idx + 1}`}
                    onBlur={(e) => {
                      const n = num(e.target.value);
                      if (Number.isFinite(n) && n >= 0 && n !== l.percent) patch(l.id, { percent: round2(Math.min(100, n)) });
                      else e.target.value = String(l.percent).replace(".", ",");
                    }}
                    onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                  />
                  <span className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[11px] text-muted pointer-events-none">%</span>
                </span>
                <span className="text-right tabular text-[12.5px] font-medium pr-1" data-installment-amount>
                  {money(l.amount)}
                </span>
                <input
                  type="date"
                  className="input h-7 w-full text-[12px]"
                  value={l.date ?? ""}
                  disabled={disabled}
                  aria-label={`Date de sortie de la tranche ${idx + 1}`}
                  title="Date de sortie (facturation / paiement)"
                  onChange={(e) => patch(l.id, { date: e.target.value || null }, "Date de la tranche")}
                />
              </div>
              <label className="flex items-center gap-1.5 text-[11.5px] text-fg-2 cursor-pointer w-fit">
                <input type="checkbox" className="accent-[var(--success)]" checked={l.invoiced} disabled={disabled} onChange={(e) => patch(l.id, { invoiced: e.target.checked }, e.target.checked ? "Tranche facturée" : "Tranche non facturée")} />
                Facturée
              </label>
            </li>
          ))}
        </ul>
      )}

      {list.length > 0 && (
        <div className={cn("flex items-center gap-2 text-[11.5px] rounded-md px-2 py-1.5", rest > 0.004 ? "bg-warning/10 text-warning" : "bg-success/10 text-success")} data-installment-total>
          <span className="flex-1">
            {rest > 0.004 ? (
              <>
                Reste à répartir : <b className="tabular">{String(rest).replace(".", ",")} %</b> ({money(round2((p.amount * rest) / 100))}), compté à la date de dépense
              </>
            ) : (
              <>
                100 % réparti · facturé : <b className="tabular">{money(lines.filter((l) => l.invoiced).reduce((s, l) => s + l.amount, 0))}</b>
              </>
            )}
          </span>
          {rest > 0.004 && !disabled && list.length > 0 && (
            <button type="button" className="underline underline-offset-2" onClick={() => patch(list[list.length - 1]!.id, { percent: round2(list[list.length - 1]!.percent + rest) }, "Répartir le reste")}>
              Ajouter à la dernière
            </button>
          )}
        </div>
      )}
      {!disabled && (
        <button type="button" className="btn-ghost h-7 text-[12px]" onClick={add} disabled={list.length > 0 && rest <= 0.004}>
          <Plus className="size-3.5" /> Ajouter une tranche
        </button>
      )}
      {!p.amount && list.length > 0 && <p className="text-[11px] text-warning">Saisissez le montant total de l&apos;offre pour calculer les montants des tranches.</p>}
    </div>
  );
}
