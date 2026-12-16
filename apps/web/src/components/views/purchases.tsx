"use client";

import { ArrowDown, ArrowUp, CalendarDays, Download, FileText, Pencil, Plus, Search, ShoppingCart, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { CommitInput } from "@/components/project/task-panel";
import { createPurchase, deletePurchases } from "@/lib/client/commands";
import { purchaseNodeId, useProject } from "@/lib/client/store";
import { PURCHASE_STATUS, type ProjectSnapshot, type PurchaseDTO, type PurchaseStatus, type TaskDTO } from "@/lib/model";
import { effectiveAmount, formatMoney, installmentLines, purchaseOutflows, summarizePurchases, unallocatedPercent, type PurchaseSummary } from "@/lib/purchases";
import { cn } from "@/lib/utils";

type SortKey = "date" | "name" | "supplier" | "reference" | "task" | "status" | "amount";

const MONTH_FMT = new Intl.DateTimeFormat("fr-BE", { month: "short", year: "2-digit" });
const monthLabel = (m: string) => MONTH_FMT.format(new Date(`${m}-01T12:00`));
const dateLabel = (d: string | null) => (d ? new Date(`${d}T12:00`).toLocaleDateString("fr-BE", { day: "2-digit", month: "2-digit", year: "numeric" }) : "");

/** Lot (tâche de 1er niveau) d'une tâche. */
function lotOf(tasks: Map<string, TaskDTO>, id: string | null): TaskDTO | null {
  let t = id ? tasks.get(id) : undefined;
  while (t?.parentId) t = tasks.get(t.parentId);
  return t ?? null;
}

export function Purchases() {
  const snap = useProject((s) => s.snap)!;
  const canPlan = useProject((s) => s.caps.includes("plan"));
  const canManage = useProject((s) => s.caps.includes("manage"));
  const dispatch = useProject((s) => s.dispatch);
  const openPurchaseId = useProject((s) => s.openPurchaseId);
  const cur = snap.project.currency;
  const money = (n: number) => formatMoney(n, cur);

  const [q, setQ] = useState("");
  const [statusFilter, setStatusFilter] = useState<PurchaseStatus | null>(null);
  const [lotFilter, setLotFilter] = useState<string>("");
  /** Mois choisi dans « Dépenses par mois » (AAAA-MM) : la liste ne garde que les achats qui ont une sortie ce mois-là. */
  const [monthFilter, setMonthFilter] = useState<string | null>(null);
  const tableRef = useRef<HTMLElement>(null);
  const outOfMonth = (p: PurchaseDTO, m: string) => purchaseOutflows(p).reduce((s, o) => (o.date?.startsWith(m) ? s + o.amount : s), 0);
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "date", dir: 1 });

  const taskById = useMemo(() => new Map(snap.tasks.map((t) => [t.id, t])), [snap.tasks]);
  const summary = useMemo(() => summarizePurchases(snap.purchases, snap.project.purchaseBudget), [snap.purchases, snap.project.purchaseBudget]);
  const lots = useMemo(() => snap.tasks.filter((t) => !t.parentId).sort((a, b) => a.order - b.order), [snap.tasks]);
  const parents = useMemo(() => [...snap.tasks].sort((a, b) => a.wbs.localeCompare(b.wbs, undefined, { numeric: true })), [snap.tasks]);

  const rows = useMemo(() => {
    const ql = q.trim().toLowerCase();
    const list = snap.purchases.filter((p) => {
      if (statusFilter && p.status !== statusFilter) return false;
      if (monthFilter && !purchaseOutflows(p).some((o) => o.date?.startsWith(monthFilter))) return false;
      if (lotFilter) {
        const lot = lotOf(taskById, p.taskId);
        if (lotFilter === "__project" ? lot !== null : lot?.id !== lotFilter) return false;
      }
      if (!ql) return true;
      const t = p.taskId ? taskById.get(p.taskId) : null;
      return `${p.name} ${p.supplier} ${p.reference} ${t?.name ?? ""} ${t?.wbs ?? ""}`.toLowerCase().includes(ql);
    });
    const val = (p: PurchaseDTO): string | number => {
      switch (sort.key) {
        case "date":
          return p.date ?? "9999";
        case "amount":
          return p.amount;
        case "task":
          return p.taskId ? (taskById.get(p.taskId)?.wbs ?? "") : "";
        case "status":
          return PURCHASE_STATUS.findIndex((s) => s.v === p.status);
        default:
          return p[sort.key].toLowerCase();
      }
    };
    return list.sort((a, b) => {
      const va = val(a);
      const vb = val(b);
      const c = typeof va === "number" && typeof vb === "number" ? va - vb : String(va).localeCompare(String(vb), "fr", { numeric: true });
      return c * sort.dir || a.order - b.order;
    });
  }, [snap.purchases, q, statusFilter, lotFilter, monthFilter, sort, taskById]);
  const shownTotal = rows.reduce((s, p) => s + effectiveAmount(p), 0);
  const monthTotal = monthFilter ? Math.round(rows.reduce((s, p) => s + outOfMonth(p, monthFilter), 0) * 100) / 100 : 0;
  const pickMonth = (m: string | null) => {
    setMonthFilter(m);
    if (m) requestAnimationFrame(() => tableRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }));
  };

  const byLot = useMemo(() => {
    const m = new Map<string, { label: string; amount: number }>();
    for (const p of snap.purchases) {
      const lot = lotOf(taskById, p.taskId);
      const key = lot?.id ?? "__project";
      const e = m.get(key) ?? { label: lot ? `${lot.wbs} ${lot.name}` : "Projet (non affecté)", amount: 0 };
      e.amount += effectiveAmount(p);
      m.set(key, e);
    }
    return [...m.entries()].map(([id, v]) => ({ id, ...v })).sort((a, b) => b.amount - a.amount);
  }, [snap.purchases, taskById]);

  const exportPdf = async () => {
    const { exportPurchasesPdf } = await import("./purchases-pdf");
    const lotLabel = lotFilter === "__project" ? "Projet (non affecté)" : lots.find((l) => l.id === lotFilter);
    const [yy, mm] = (monthFilter ?? "").split("-");
    const scope = [
      statusFilter && `statut ${PURCHASE_STATUS.find((x) => x.v === statusFilter)?.label.toLowerCase()}`,
      lotFilter && `lot ${typeof lotLabel === "string" ? lotLabel : lotLabel ? `${lotLabel.wbs} ${lotLabel.name}` : ""}`,
      monthFilter && `sorties en ${new Date(Number(yy), Number(mm) - 1, 1).toLocaleDateString("fr-BE", { month: "long", year: "numeric" })}`,
      q.trim() && `recherche « ${q.trim()} »`,
    ]
      .filter(Boolean)
      .join(" · ");
    try {
      await exportPurchasesPdf({
        project: { code: snap.project.code, name: snap.project.name, clientName: snap.project.clientName ?? null, currency: cur },
        purchases: rows,
        summary,
        byLot,
        taskLabel: (p) => {
          const t = p.taskId ? taskById.get(p.taskId) : undefined;
          return t ? `${t.wbs} ${t.name}` : "";
        },
        scope,
      });
    } catch {
      toast.error("Export PDF impossible");
    }
  };

  const update = (id: string, patch: Partial<PurchaseDTO>) => dispatch([{ op: "purchase.update", id, patch }], { label: "Modifier l'achat" });
  const open = (id: string) => {
    const s = useProject.getState();
    s.select([purchaseNodeId(id)], purchaseNodeId(id));
    s.openPurchase(id);
  };
  const header = (key: SortKey, label: string, cls = "") => (
    <th className={cn("font-semibold px-2 h-8 border-b border-line bg-surface sticky top-0 z-10 select-none cursor-pointer hover:text-fg", cls)} onClick={() => setSort((s) => ({ key, dir: s.key === key ? ((-s.dir) as 1 | -1) : 1 }))} aria-sort={sort.key === key ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
      <span className="inline-flex items-center gap-1">
        {label}
        {sort.key === key && (sort.dir === 1 ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}
      </span>
    </th>
  );

  return (
    <div className="flex-1 min-h-0 overflow-y-auto scroll-thin bg-bg">
      <div className="p-4 space-y-4 max-w-[1800px]">
        <div className="flex items-center gap-2 flex-wrap">
          <h1 className="font-semibold text-[15px] flex items-center gap-2">
            <ShoppingCart className="size-4 text-brand" /> Achats et budget
          </h1>
          <span className="text-[12px] text-muted">
            {snap.purchases.length} achat{snap.purchases.length > 1 ? "s" : ""} · montants HT · ajoutez-en depuis le Mind Map avec <span className="kbd">Alt+A</span>
          </span>
          <div className="ml-auto flex items-center gap-1.5">
            <button className="btn-outline" onClick={() => void exportPdf()} title="Exporter en PDF : budget, graphiques et achats affichés (filtres appliqués)">
              <FileText className="size-3.5" /> PDF
            </button>
            <a className="btn-outline" href={`/api/projects/${snap.project.id}/export?format=purchases-xlsx`} download>
              <Download className="size-3.5" /> Excel
            </a>
            <a className="btn-outline" href={`/api/projects/${snap.project.id}/export?format=purchases-csv`} download>
              <Download className="size-3.5" /> CSV
            </a>
            {canPlan && (
              <button className="btn-primary" onClick={() => createPurchase(lotFilter && lotFilter !== "__project" ? lotFilter : null)}>
                <Plus className="size-3.5" /> Achat
              </button>
            )}
          </div>
        </div>

        <Kpis summary={summary} money={money} canManage={canManage} snap={snap} />

        {summary.months.length > 0 ? (
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,0.8fr)] [&>*]:min-w-0 gap-4">
            <section className="panel p-3" aria-labelledby="cum-title">
              <h2 id="cum-title" className="font-semibold text-[13px]">
                Cumul des achats {summary.budget !== null && <span className="font-normal text-muted">par rapport au budget</span>}
              </h2>
              <p className="text-[11.5px] text-muted mb-2">Montant cumulé à la fin de chaque mois, selon la date de sortie de chaque tranche de facturation (ou de l'achat).</p>
              <CumulativeChart summary={summary} money={money} />
            </section>
            <section className="panel p-3" aria-labelledby="month-title">
              <h2 id="month-title" className="font-semibold text-[13px]">Dépenses par mois</h2>
              <p className="text-[11.5px] text-muted mb-2">Engagé (commandé, reçu, facturé) et encore prévu. Cliquez sur un mois pour filtrer la liste.</p>
              <MonthlyChart summary={summary} money={money} selected={monthFilter} onSelect={(m) => pickMonth(m === monthFilter ? null : m)} />
            </section>
            <section className="panel p-3" aria-labelledby="lot-title">
              <h2 id="lot-title" className="font-semibold text-[13px]">Répartition par lot</h2>
              <p className="text-[11.5px] text-muted mb-2">Montant par lot. Cliquez sur un lot pour filtrer la liste.</p>
              <ul className="space-y-2.5 max-h-[260px] overflow-y-auto scroll-thin pr-1">
                {byLot.map((l) => {
                  const max = byLot[0]?.amount || 1;
                  return (
                    <li key={l.id}>
                      <button className="w-full text-left group" onClick={() => setLotFilter((f) => (f === l.id ? "" : l.id))} title="Filtrer le tableau sur ce lot">
                        <div className="flex items-baseline justify-between gap-2 text-[12px]">
                          <span className={cn("truncate", lotFilter === l.id && "font-semibold text-brand")}>{l.label}</span>
                          <span className="tabular font-medium whitespace-nowrap">{money(l.amount)}</span>
                        </div>
                        <div className="mt-1 h-2 rounded-full bg-[var(--viz-grid)] overflow-hidden">
                          <div className="h-full rounded-full bg-[var(--viz-committed)] group-hover:opacity-80" style={{ width: `${Math.max(1.5, (l.amount / max) * 100)}%` }} />
                        </div>
                        <div className="text-[10.5px] text-muted mt-0.5">{summary.total ? Math.round((l.amount / summary.total) * 100) : 0} % du total</div>
                      </button>
                    </li>
                  );
                })}
              </ul>
              {summary.undated > 0 && <p className="mt-3 text-[11.5px] text-muted">Dont {money(summary.undated)} sans date (absents des graphiques).</p>}
            </section>
          </div>
        ) : snap.purchases.length > 0 ? (
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,0.8fr)] [&>*]:min-w-0 gap-4">
            <section className="panel p-3" aria-labelledby="lot-title">
              <h2 id="lot-title" className="font-semibold text-[13px]">Répartition par lot</h2>
              <p className="text-[11.5px] text-muted mb-2">Montant par lot. Cliquez sur un lot pour filtrer la liste.</p>
              <ul className="space-y-2.5 max-h-[260px] overflow-y-auto scroll-thin pr-1">
                {byLot.map((l) => {
                  const max = byLot[0]?.amount || 1;
                  return (
                    <li key={l.id}>
                      <button className="w-full text-left group" onClick={() => setLotFilter((f) => (f === l.id ? "" : l.id))} title="Filtrer le tableau sur ce lot">
                        <div className="flex items-baseline justify-between gap-2 text-[12px]">
                          <span className={cn("truncate", lotFilter === l.id && "font-semibold text-brand")}>{l.label}</span>
                          <span className="tabular font-medium whitespace-nowrap">{money(l.amount)}</span>
                        </div>
                        <div className="mt-1 h-2 rounded-full bg-[var(--viz-grid)] overflow-hidden">
                          <div className="h-full rounded-full bg-[var(--viz-committed)] group-hover:opacity-80" style={{ width: `${Math.max(1.5, (l.amount / max) * 100)}%` }} />
                        </div>
                        <div className="text-[10.5px] text-muted mt-0.5">{summary.total ? Math.round((l.amount / summary.total) * 100) : 0} % du total</div>
                      </button>
                    </li>
                  );
                })}
              </ul>
              {summary.undated > 0 && <p className="mt-3 text-[11.5px] text-muted">Dont {money(summary.undated)} sans date (absents des graphiques).</p>}
            </section>
          </div>
        ) : (
          snap.purchases.length === 0 && (
            <div className="panel p-8 text-center text-muted">
              <ShoppingCart className="size-6 mx-auto mb-2 opacity-60" />
              <p className="font-medium text-fg">Aucun achat pour l&apos;instant</p>
              <p className="text-[12.5px] mt-1">
                Dans le Mind Map, sélectionnez une tâche puis appuyez sur <span className="kbd">Alt+A</span> (<span className="kbd">⌥A</span> sur Mac), ou cliquez sur « Achat » ci-dessus.
              </p>
            </div>
          )
        )}

        {snap.purchases.length > 0 && (
          <div>
            <section ref={tableRef} className="panel overflow-hidden scroll-mt-3" aria-label="Tableau des achats">
              <div className="flex items-center gap-2 p-2 border-b border-line flex-wrap">
                <div className="relative">
                  <Search className="size-3.5 absolute left-2 top-1/2 -translate-y-1/2 text-muted" />
                  <input className="input h-7 w-[220px] pl-7" placeholder="Rechercher (libellé, fournisseur, réf.)" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Rechercher un achat" />
                </div>
                <select className="input h-7 w-[200px]" value={lotFilter} onChange={(e) => setLotFilter(e.target.value)} aria-label="Filtrer par lot">
                  <option value="">Tous les lots</option>
                  {lots.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.wbs} {l.name}
                    </option>
                  ))}
                  <option value="__project">Projet (non affecté)</option>
                </select>
                {monthFilter && (
                  <span className="chip h-7 pl-2.5 pr-1 bg-brand text-white text-[11.5px] gap-1" data-month-filter>
                    <CalendarDays className="size-3.5" />
                    Sorties de <span className="capitalize">{monthLabel(monthFilter)}</span>
                    <button className="size-5 grid place-items-center rounded hover:bg-white/20" onClick={() => setMonthFilter(null)} aria-label="Retirer le filtre du mois" title="Retirer le filtre">
                      <X className="size-3.5" />
                    </button>
                  </span>
                )}
                <div className="flex gap-1">
                  {PURCHASE_STATUS.map((s) => (
                    <button
                      key={s.v}
                      className={cn("chip h-7 px-2 border text-[11.5px]", statusFilter === s.v ? "text-white border-transparent" : "border-line text-fg-2 hover:bg-surface-2")}
                      style={statusFilter === s.v ? { background: s.color } : undefined}
                      aria-pressed={statusFilter === s.v}
                      onClick={() => setStatusFilter((f) => (f === s.v ? null : s.v))}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-[12.5px] border-separate border-spacing-0 min-w-[1080px]">
                  <thead>
                    <tr className="text-left text-[11px] text-muted">
                      {header("date", "Date", "w-[136px]")}
                      {header("name", "Libellé", "min-w-[240px]")}
                      {header("supplier", "Fournisseur", "w-[150px]")}
                      {header("reference", "Référence", "w-[124px]")}
                      {header("task", "Rattaché à", "w-[170px]")}
                      {header("status", "Statut", "w-[132px]")}
                      {header("amount", "Montant total HT", "w-[130px] text-right")}
                      <th className="px-2 h-8 border-b border-line bg-surface sticky top-0 z-10 w-[36px]" aria-label="Actions" />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((p) => {
                      const st = PURCHASE_STATUS.find((s) => s.v === p.status)!;
                      return (
                        <tr
                          key={p.id}
                          className={cn("group", openPurchaseId === p.id ? "bg-brand-soft" : "hover:bg-surface-2/60", p.status === "CANCELLED" && "[&_input]:line-through [&_input]:text-muted [&_td]:opacity-70")}
                          data-purchase-row={p.id}
                          data-cancelled={p.status === "CANCELLED" || undefined}
                          title={p.status === "CANCELLED" ? `Achat annulé : exclu des totaux${effectiveAmount(p) ? ` (sauf ${money(effectiveAmount(p))} déjà facturés)` : ""}` : undefined}
                        >
                          <td className="px-1 h-9 border-b border-line/70">
                            <input type="date" className="cell-input tabular" disabled={!canPlan} value={p.date ?? ""} onChange={(e) => update(p.id, { date: e.target.value || null })} aria-label="Date de dépense" />
                          </td>
                          <td className="px-1 border-b border-line/70">
                            <div className="flex items-center gap-1">
                              <CommitInput value={p.name} disabled={!canPlan} placeholder="Sans libellé" className="cell-input font-medium" onCommit={(name) => update(p.id, { name })} />
                              {p.installments?.length ? (
                                <button
                                  className={cn("chip h-5 px-1.5 text-[10.5px] shrink-0 tabular border", unallocatedPercent(p) > 0.004 ? "border-warning text-warning" : "border-line text-fg-2")}
                                  onClick={() => open(p.id)}
                                  title={installmentLines(p)
                                    .map((l) => `${l.label || "Tranche"} : ${String(l.percent).replace(".", ",")} % = ${money(l.amount)}${l.date ? ` le ${l.date.split("-").reverse().join("/")}` : ""}${l.invoiced ? " (facturée)" : ""}`)
                                    .concat(unallocatedPercent(p) > 0.004 ? [`Non réparti : ${String(unallocatedPercent(p)).replace(".", ",")} %`] : [])
                                    .join("\n")}
                                  aria-label={`${p.installments.length} tranches de facturation`}
                                >
                                  {p.installments.filter((i) => i.invoiced).length}/{p.installments.length} tranches
                                </button>
                              ) : null}
                              <button className="btn-icon h-6 w-6 opacity-0 group-hover:opacity-100 focus:opacity-100" onClick={() => open(p.id)} title="Ouvrir la fiche (notes, détails)" aria-label="Ouvrir la fiche">
                                <Pencil className="size-3" />
                              </button>
                            </div>
                          </td>
                          <td className="px-1 border-b border-line/70">
                            <CommitInput value={p.supplier} disabled={!canPlan} placeholder="—" className="cell-input" onCommit={(supplier) => update(p.id, { supplier })} />
                          </td>
                          <td className="px-1 border-b border-line/70">
                            <CommitInput value={p.reference} disabled={!canPlan} placeholder="—" className="cell-input font-mono text-[12px]" onCommit={(reference) => update(p.id, { reference })} />
                          </td>
                          <td className="px-1 border-b border-line/70">
                            <select className="cell-input" disabled={!canPlan} value={p.taskId ?? ""} onChange={(e) => update(p.id, { taskId: e.target.value || null })} aria-label="Tâche de rattachement">
                              <option value="">Projet (racine)</option>
                              {parents.map((t) => (
                                <option key={t.id} value={t.id}>
                                  {t.wbs} {t.name || "Sans nom"}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="px-1 border-b border-line/70">
                            <div className="flex items-center gap-1.5 pl-1">
                              <span className="size-2 rounded-full shrink-0" style={{ background: st.color }} />
                              <select className="cell-input" disabled={!canPlan} value={p.status} onChange={(e) => update(p.id, { status: e.target.value as PurchaseStatus })} aria-label="Statut">
                                {PURCHASE_STATUS.map((s) => (
                                  <option key={s.v} value={s.v}>
                                    {s.label}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </td>
                          <td className="px-1 border-b border-line/70">
                            <CommitInput
                              type="number"
                              value={String(p.amount)}
                              disabled={!canPlan}
                              className="cell-input text-right tabular font-semibold"
                              onCommit={(v) => {
                                const n = Number(v.replace(",", "."));
                                if (Number.isFinite(n)) update(p.id, { amount: n });
                              }}
                            />
                            {monthFilter && outOfMonth(p, monthFilter) !== p.amount && (
                              <span className="block text-right pr-2 -mt-0.5 pb-1 text-[11px] text-brand tabular" title="Part de cet achat qui sort ce mois-là" data-month-part>
                                ce mois : {money(outOfMonth(p, monthFilter))}
                              </span>
                            )}
                          </td>
                          <td className="px-1 border-b border-line/70 text-center">
                            {canPlan && (
                              <button className="btn-icon h-6 w-6 opacity-0 group-hover:opacity-100 focus:opacity-100 text-danger" onClick={() => deletePurchases([p.id])} title="Supprimer l'achat" aria-label="Supprimer l'achat">
                                <Trash2 className="size-3.5" />
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="font-semibold">
                      <td colSpan={6} className="px-3 h-9 text-right text-muted text-[12px]">
                        {rows.length !== snap.purchases.length ? (rows.length === 1 ? "Total de l'achat affiché" : `Total des ${rows.length} achats affichés`) : "Total"}
                      </td>
                      <td className="px-2 text-right tabular">{money(shownTotal)}</td>
                      <td />
                    </tr>
                    {monthFilter && (
                      <tr className="font-semibold text-brand">
                        <td colSpan={6} className="px-3 h-9 text-right text-[12px]">
                          Sorti en <span className="capitalize">{monthLabel(monthFilter)}</span> (tranches et achats de ce mois)
                        </td>
                        <td className="px-2 text-right tabular" data-month-total>
                          {money(monthTotal)}
                        </td>
                        <td />
                      </tr>
                    )}
                  </tfoot>
                </table>
              </div>
              {rows.length === 0 && <p className="p-4 text-center text-muted text-[12.5px]">Aucun achat ne correspond aux filtres.</p>}
            </section>

          </div>
        )}
      </div>
    </div>
  );
}

// ---- Indicateurs ------------------------------------------------------------------

function Kpis({ summary, money, canManage, snap }: { summary: PurchaseSummary; money: (n: number) => string; canManage: boolean; snap: ProjectSnapshot }) {
  const [editing, setEditing] = useState(false);
  const replace = useProject((s) => s.replaceSnapshot);
  const saveBudget = async (raw: string) => {
    setEditing(false);
    const v = raw.trim() === "" ? null : Number(raw.replace(",", ".").replace(/\s/g, ""));
    if (v !== null && (!Number.isFinite(v) || v < 0)) return toast.error("Budget invalide");
    if (v === snap.project.purchaseBudget) return;
    const r = await fetch(`/api/projects/${snap.project.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ purchaseBudget: v }) });
    if (!r.ok) return toast.error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? "Enregistrement impossible");
    replace(((await r.json()) as { snapshot: ProjectSnapshot }).snapshot);
    toast.success(v === null ? "Budget achats retiré" : `Budget achats : ${money(v)}`);
  };
  const b = summary.budget;
  const pct = (n: number) => (b ? `${Math.min(100, (n / Math.max(b, summary.total)) * 100)}%` : "0%");

  return (
    <section className="panel p-3" aria-label="Budget des achats">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div>
          <div className="text-[11.5px] text-muted flex items-center gap-1">Budget achats (commandes matériel)</div>
          {editing ? (
            <input
              autoFocus
              type="number"
              min={0}
              step={100}
              className="input h-8 w-full text-[16px] font-semibold tabular mt-0.5"
              defaultValue={b ?? ""}
              placeholder="Ex. 60000"
              aria-label="Budget initial des achats"
              onBlur={(e) => void saveBudget(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                if (e.key === "Escape") setEditing(false);
              }}
            />
          ) : (
            <button
              className={cn("mt-0.5 text-[20px] font-semibold tabular flex items-center gap-1.5 rounded", canManage && "hover:text-brand")}
              disabled={!canManage}
              onClick={() => setEditing(true)}
              title={canManage ? "Modifier le budget initial des achats" : "Réservé au chef de projet et aux administrateurs"}
            >
              {b !== null ? money(b) : <span className="text-[14px] text-muted font-medium">{canManage ? "Définir le budget" : "Non défini"}</span>}
              {canManage && <Pencil className="size-3.5 text-muted" />}
            </button>
          )}
        </div>
        <Kpi
          label="Total des achats saisis"
          value={money(summary.total)}
          sub={[b ? `${Math.round((summary.total / b) * 100)} % du budget` : "", summary.cancelled.count ? `${summary.cancelled.count} annulé${summary.cancelled.count > 1 ? "s" : ""} (${money(summary.cancelled.amount)}) non compté${summary.cancelled.count > 1 ? "s" : ""}` : ""].filter(Boolean).join(" · ") || undefined}
        />
        <Kpi label="Engagé (commandé, reçu, facturé)" value={money(summary.committed)} sub={`Prévu : ${money(summary.planned)} · déjà facturé : ${money(summary.invoiced)}`} />
        {summary.remaining !== null ? (
          <Kpi label={summary.overBudget ? "Dépassement du budget" : "Reste disponible"} value={money(Math.abs(summary.remaining))} tone={summary.overBudget ? "danger" : "success"} />
        ) : (
          <Kpi label="Reste disponible" value="—" sub="Définissez un budget" />
        )}
      </div>
      {b !== null && b > 0 && (
        <div className="mt-3">
          <div className="h-3 rounded-full bg-[var(--viz-grid)] flex overflow-hidden gap-[2px]" role="img" aria-label={`Engagé ${money(summary.committed)}, prévu ${money(summary.planned)}, budget ${money(b)}`}>
            {summary.committed > 0 && <div className="h-full bg-[var(--viz-committed)] rounded-l-full" style={{ width: pct(summary.committed) }} />}
            {summary.planned > 0 && <div className={cn("h-full bg-[var(--viz-planned)]", summary.committed <= 0 && "rounded-l-full")} style={{ width: pct(summary.planned) }} />}
          </div>
          <div className="mt-1.5 flex items-center gap-4 text-[11px] text-muted">
            <span className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-sm bg-[var(--viz-committed)]" /> Engagé
            </span>
            <span className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-sm bg-[var(--viz-planned)]" /> Prévu
            </span>
            <span className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-sm bg-[var(--viz-grid)] border border-line" /> Disponible
            </span>
            {summary.overBudget && <span className="text-danger font-medium ml-auto">Le total dépasse le budget de {money(-summary.remaining!)}</span>}
          </div>
        </div>
      )}
    </section>
  );
}

function Kpi({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "danger" | "success" }) {
  return (
    <div>
      <div className="text-[11.5px] text-muted">{label}</div>
      <div className={cn("mt-0.5 text-[20px] font-semibold tabular", tone === "danger" && "text-danger", tone === "success" && "text-success")}>{value}</div>
      {sub && <div className="text-[11.5px] text-muted">{sub}</div>}
    </div>
  );
}

// ---- Graphiques (SVG, sans bibliothèque) -------------------------------------------

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(600);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.floor(e!.contentRect.width))));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/** Graduations « rondes » de 0 au maximum. */
function niceTicks(max: number, count = 4) {
  if (max <= 0) return [0, 1];
  const raw = max / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw)!;
  const top = Math.ceil(max / step) * step;
  return Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
}
const axisMoney = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toLocaleString("fr-BE", { maximumFractionDigits: 1 })} M` : n >= 10_000 ? `${Math.round(n / 1000)} k` : n.toLocaleString("fr-BE"));

const H = 220;
const M = { l: 52, r: 16, t: 14, b: 26 };

function Tooltip({ x, y, w, children }: { x: number; y: number; w: number; children: React.ReactNode }) {
  const left = Math.min(Math.max(x + 12, 4), w - 196);
  return (
    <div className="absolute z-10 pointer-events-none panel shadow-[var(--shadow-pop)] px-2.5 py-1.5 text-[11.5px] w-[188px]" style={{ left, top: Math.max(0, y - 10) }}>
      {children}
    </div>
  );
}

function CumulativeChart({ summary, money }: { summary: PurchaseSummary; money: (n: number) => string }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const ms = summary.months;
  const committedCum = ms.reduce<number[]>((acc, m) => [...acc, (acc[acc.length - 1] ?? 0) + m.committed], []);
  const max = Math.max(summary.budget ?? 0, ms[ms.length - 1]?.cumulative ?? 0);
  const ticks = niceTicks(max);
  const top = ticks[ticks.length - 1]!;
  const iw = w - M.l - M.r;
  const ih = H - M.t - M.b;
  const x = (i: number) => M.l + (ms.length === 1 ? iw / 2 : (i / (ms.length - 1)) * iw);
  const y = (v: number) => M.t + ih - (v / top) * ih;
  const line = ms.map((m, i) => `${i ? "L" : "M"}${x(i)},${y(m.cumulative)}`).join("");
  const area = `${line}L${x(ms.length - 1)},${y(0)}L${x(0)},${y(0)}Z`;
  const budgetY = summary.budget !== null ? y(summary.budget) : null;
  const every = Math.ceil(ms.length / Math.max(1, Math.floor(iw / 64)));

  return (
    <div ref={ref} className="relative">
      <svg width={w} height={H} role="img" aria-label={`Cumul des achats : ${money(ms[ms.length - 1]?.cumulative ?? 0)} à fin ${monthLabel(ms[ms.length - 1]?.month ?? "2000-01")}`} onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={M.l} x2={w - M.r} y1={y(t)} y2={y(t)} stroke="var(--viz-grid)" strokeWidth={1} />
            <text x={M.l - 6} y={y(t)} textAnchor="end" dominantBaseline="middle" className="fill-[var(--text-muted)] text-[10.5px] tabular">
              {axisMoney(t)}
            </text>
          </g>
        ))}
        {ms.map((m, i) =>
          i % every === 0 || i === ms.length - 1 ? (
            <text key={m.month} x={x(i)} y={H - 8} textAnchor="middle" className="fill-[var(--text-muted)] text-[10.5px]">
              {monthLabel(m.month)}
            </text>
          ) : null,
        )}
        {budgetY !== null && (
          <g>
            <line x1={M.l} x2={w - M.r} y1={budgetY} y2={budgetY} stroke="var(--text)" strokeWidth={1.5} strokeDasharray="6 4" opacity={0.65} />
            <text x={w - M.r} y={budgetY - 5} textAnchor="end" className="fill-[var(--text)] text-[11px] font-medium">
              Budget {money(summary.budget!)}
            </text>
          </g>
        )}
        <path d={area} fill="var(--viz-committed)" opacity={0.1} />
        <path d={line} fill="none" stroke="var(--viz-committed)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={M.t} y2={M.t + ih} stroke="var(--text-muted)" strokeWidth={1} />}
        {ms.map((m, i) => (
          <circle key={m.month} cx={x(i)} cy={y(m.cumulative)} r={hover === i || i === ms.length - 1 ? 4.5 : 0} fill="var(--viz-committed)" stroke="var(--surface)" strokeWidth={2} />
        ))}
        {ms.length > 0 && (
          <text
            x={Math.min(x(ms.length - 1), w - M.r - 4)}
            y={y(ms[ms.length - 1]!.cumulative) + (budgetY !== null && Math.abs(y(ms[ms.length - 1]!.cumulative) - budgetY) < 22 ? 18 : -10)} textAnchor={ms.length === 1 ? "middle" : "end"} className="fill-[var(--text)] text-[11px] font-semibold tabular">
            {money(ms[ms.length - 1]!.cumulative)}
          </text>
        )}
        {/* Zones de survol plus larges que les marques */}
        {ms.map((m, i) => {
          const half = ms.length === 1 ? iw / 2 : iw / (ms.length - 1) / 2;
          return <rect key={m.month} x={x(i) - half} y={M.t} width={half * 2} height={ih} fill="transparent" onMouseEnter={() => setHover(i)} />;
        })}
      </svg>
      {hover !== null && ms[hover] && (
        <Tooltip x={x(hover)} y={y(ms[hover].cumulative)} w={w}>
          <div className="font-semibold mb-0.5 capitalize">Fin {monthLabel(ms[hover].month)}</div>
          <div className="flex justify-between">
            <span className="text-muted">Cumul total</span>
            <span className="tabular font-medium">{money(ms[hover].cumulative)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted">dont engagé</span>
            <span className="tabular">{money(committedCum[hover]!)}</span>
          </div>
          {summary.budget !== null && (
            <div className="flex justify-between">
              <span className="text-muted">Reste au budget</span>
              <span className={cn("tabular", summary.budget - ms[hover].cumulative < 0 && "text-danger")}>{money(summary.budget - ms[hover].cumulative)}</span>
            </div>
          )}
        </Tooltip>
      )}
    </div>
  );
}

function MonthlyChart({ summary, money, selected, onSelect }: { summary: PurchaseSummary; money: (n: number) => string; selected: string | null; onSelect: (month: string) => void }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const ms = summary.months;
  const ticks = niceTicks(Math.max(...ms.map((m) => m.amount), 1));
  const top = ticks[ticks.length - 1]!;
  const iw = w - M.l - M.r;
  const ih = H - M.t - M.b;
  const band = iw / ms.length;
  const bw = Math.min(24, band * 0.6);
  const y = (v: number) => M.t + ih - (v / top) * ih;
  const every = Math.ceil(ms.length / Math.max(1, Math.floor(iw / 64)));
  const r = 4;
  /** Colonne arrondie en haut, carrée à la base. */
  const col = (x0: number, y0: number, y1: number, rounded: boolean) => {
    const h = y1 - y0;
    if (h <= 0) return "";
    const rr = rounded ? Math.min(r, h, bw / 2) : 0;
    return `M${x0},${y1}V${y0 + rr}Q${x0},${y0} ${x0 + rr},${y0}H${x0 + bw - rr}Q${x0 + bw},${y0} ${x0 + bw},${y0 + rr}V${y1}Z`;
  };

  return (
    <div ref={ref} className="relative">
      <div className="flex items-center gap-4 text-[11px] text-muted mb-1" aria-hidden>
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm bg-[var(--viz-committed)]" /> Engagé
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm bg-[var(--viz-planned)]" /> Prévu
        </span>
      </div>
      <svg width={w} height={H} role="img" aria-label="Dépenses par mois, engagé et prévu" onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={M.l} x2={w - M.r} y1={y(t)} y2={y(t)} stroke="var(--viz-grid)" strokeWidth={1} />
            <text x={M.l - 6} y={y(t)} textAnchor="end" dominantBaseline="middle" className="fill-[var(--text-muted)] text-[10.5px] tabular">
              {axisMoney(t)}
            </text>
          </g>
        ))}
        {ms.map((m, i) => {
          const x0 = M.l + i * band + (band - bw) / 2;
          const yc = y(m.committed);
          const yt = y(m.amount);
          const planned = m.amount - m.committed;
          return (
            <g key={m.month} opacity={selected ? (selected === m.month ? 1 : 0.35) : hover === null || hover === i ? 1 : 0.55}>
              {m.committed > 0 && <path d={col(x0, yc, y(0), planned <= 0)} fill="var(--viz-committed)" />}
              {planned > 0 && <path d={col(x0, yt, (m.committed > 0 ? yc : y(0)) - (m.committed > 0 ? 2 : 0), true)} fill="var(--viz-planned)" />}
              {(i % every === 0 || i === ms.length - 1) && (
                <text x={x0 + bw / 2} y={H - 8} textAnchor="middle" className="fill-[var(--text-muted)] text-[10.5px]">
                  {monthLabel(m.month)}
                </text>
              )}
              {selected === m.month && <rect x={M.l + i * band + 2} y={M.t} width={band - 4} height={ih} rx={4} fill="var(--brand)" opacity={0.07} />}
              <rect
                x={M.l + i * band}
                y={M.t}
                width={band}
                height={ih}
                fill="transparent"
                className={m.amount > 0 ? "cursor-pointer" : undefined}
                onMouseEnter={() => setHover(i)}
                onClick={() => m.amount > 0 && onSelect(m.month)}
                role={m.amount > 0 ? "button" : undefined}
                aria-label={m.amount > 0 ? `Filtrer la liste sur ${monthLabel(m.month)} (${money(m.amount)})` : undefined}
                aria-pressed={m.amount > 0 ? selected === m.month : undefined}
                data-month={m.month}
              />
            </g>
          );
        })}
        <line x1={M.l} x2={w - M.r} y1={y(0)} y2={y(0)} stroke="var(--border-strong)" strokeWidth={1} />
      </svg>
      {hover !== null && ms[hover] && (
        <Tooltip x={M.l + hover * band + band / 2} y={y(ms[hover].amount)} w={w}>
          <div className="font-semibold mb-0.5 capitalize">{monthLabel(ms[hover].month)}</div>
          <div className="flex justify-between">
            <span className="text-muted">Engagé</span>
            <span className="tabular">{money(ms[hover].committed)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted">Prévu</span>
            <span className="tabular">{money(ms[hover].amount - ms[hover].committed)}</span>
          </div>
          <div className="flex justify-between font-medium border-t border-line mt-1 pt-1">
            <span>Total du mois</span>
            <span className="tabular">{money(ms[hover].amount)}</span>
          </div>
          {ms[hover].amount > 0 && <div className="text-[11px] text-muted mt-1">{selected === ms[hover].month ? "Cliquer pour retirer le filtre" : "Cliquer pour filtrer la liste"}</div>}
        </Tooltip>
      )}
    </div>
  );
}
