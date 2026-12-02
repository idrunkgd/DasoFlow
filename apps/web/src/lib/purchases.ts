import type { PurchaseDTO, TaskDTO } from "./model";

export const COMMITTED_STATUSES = new Set(["ORDERED", "RECEIVED", "INVOICED"]);

export interface PurchaseSummary {
  /** Somme de tous les achats saisis (prévus + engagés). */
  total: number;
  /** Commandé, reçu ou facturé. */
  committed: number;
  /** Encore au stade « prévu ». */
  planned: number;
  budget: number | null;
  /** Budget − total (négatif si dépassement), nul sans budget. */
  remaining: number | null;
  overBudget: boolean;
  /** Part du budget consommée par le total (0–∞), nulle sans budget. */
  usedRatio: number | null;
  /** Montant des achats sans date. */
  undated: number;
  /** Mois consécutifs du premier au dernier achat daté, avec cumul. */
  months: { month: string; amount: number; committed: number; cumulative: number }[];
}

const round = (n: number) => Math.round(n * 100) / 100;

export function summarizePurchases(purchases: PurchaseDTO[], budget: number | null): PurchaseSummary {
  let total = 0;
  let committed = 0;
  let undated = 0;
  const byMonth = new Map<string, { amount: number; committed: number }>();
  for (const p of purchases) {
    total += p.amount;
    const isCommitted = COMMITTED_STATUSES.has(p.status);
    if (isCommitted) committed += p.amount;
    if (!p.date) {
      undated += p.amount;
      continue;
    }
    const m = p.date.slice(0, 7);
    const cur = byMonth.get(m) ?? { amount: 0, committed: 0 };
    cur.amount += p.amount;
    if (isCommitted) cur.committed += p.amount;
    byMonth.set(m, cur);
  }
  const keys = [...byMonth.keys()].sort();
  const months: PurchaseSummary["months"] = [];
  if (keys.length) {
    let [y, mo] = keys[0]!.split("-").map(Number) as [number, number];
    const last = keys[keys.length - 1]!;
    let cumulative = 0;
    for (;;) {
      const key = `${y}-${String(mo).padStart(2, "0")}`;
      const v = byMonth.get(key) ?? { amount: 0, committed: 0 };
      cumulative += v.amount;
      months.push({ month: key, amount: round(v.amount), committed: round(v.committed), cumulative: round(cumulative) });
      if (key === last) break;
      mo += 1;
      if (mo > 12) {
        mo = 1;
        y += 1;
      }
    }
  }
  total = round(total);
  committed = round(committed);
  return {
    total,
    committed,
    planned: round(total - committed),
    budget,
    remaining: budget === null ? null : round(budget - total),
    overBudget: budget !== null && total > budget + 0.004,
    usedRatio: budget ? total / budget : null,
    undated: round(undated),
    months,
  };
}

/** Somme des achats d'une tâche et de toute sa descendance (pour les récapitulatives et le Mind Map). */
export function purchaseTotalsByTask(tasks: TaskDTO[], purchases: PurchaseDTO[]): Map<string, number> {
  const own = new Map<string, number>();
  for (const p of purchases) if (p.taskId) own.set(p.taskId, (own.get(p.taskId) ?? 0) + p.amount);
  const children = new Map<string | null, TaskDTO[]>();
  for (const t of tasks) children.set(t.parentId, [...(children.get(t.parentId) ?? []), t]);
  const out = new Map<string, number>();
  const walk = (t: TaskDTO): number => {
    let s = own.get(t.id) ?? 0;
    for (const c of children.get(t.id) ?? []) s += walk(c);
    if (s) out.set(t.id, round(s));
    return s;
  };
  for (const t of children.get(null) ?? []) walk(t);
  return out;
}

export function formatMoney(n: number, currency = "EUR", opts: { compact?: boolean } = {}) {
  return new Intl.NumberFormat("fr-BE", {
    style: "currency",
    currency,
    maximumFractionDigits: opts.compact || Number.isInteger(n) ? 0 : 2,
    minimumFractionDigits: opts.compact || Number.isInteger(n) ? 0 : 2,
    notation: opts.compact && Math.abs(n) >= 100_000 ? "compact" : "standard",
  }).format(n);
}
