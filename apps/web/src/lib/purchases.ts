import type { PurchaseDTO, PurchaseInstallment, TaskDTO } from "./model";

export const COMMITTED_STATUSES = new Set(["ORDERED", "RECEIVED", "INVOICED"]);

/**
 * Montant retenu d'un achat : le prix de l'offre, ou pour un achat annulé uniquement ce qui a déjà été facturé
 * (tranches cochées « facturée ») — l'argent réellement sorti.
 */
export function effectiveAmount(p: PurchaseDTO): number {
  if (p.status !== "CANCELLED") return p.amount;
  return round(installmentLines(p).filter((l) => l.invoiced).reduce((s, l) => s + l.amount, 0));
}
export const isCancelled = (p: Pick<PurchaseDTO, "status">) => p.status === "CANCELLED";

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
  /** Montant des achats (ou tranches) sans date. */
  undated: number;
  /** Déjà facturé : tranches cochées « facturée », ou achats au statut Facturé sans tranches. */
  invoiced: number;
  /** Achats annulés : nombre et montant des offres retiré des totaux (hors part déjà facturée). */
  cancelled: { count: number; amount: number };
  /** Mois consécutifs du premier au dernier achat daté, avec cumul. */
  months: { month: string; amount: number; committed: number; cumulative: number }[];
}

const round = (n: number) => Math.round(n * 100) / 100;

export interface InstallmentLine extends PurchaseInstallment {
  amount: number;
}
/** Tranches d'un achat avec leur montant ; la dernière absorbe l'arrondi pour que la somme tombe juste. */
export function installmentLines(p: Pick<PurchaseDTO, "amount" | "installments">): InstallmentLine[] {
  const list = p.installments ?? [];
  const total = list.reduce((s, i) => s + i.percent, 0);
  const lines = list.map((i) => ({ ...i, amount: round((p.amount * i.percent) / 100) }));
  if (lines.length && Math.abs(total - 100) < 0.005) {
    const sum = lines.reduce((s, l) => s + l.amount, 0);
    lines[lines.length - 1]!.amount = round(lines[lines.length - 1]!.amount + (p.amount - sum));
  }
  return lines;
}
/** Pourcentage non réparti (100 − somme des tranches), 0 sans tranches. */
export function unallocatedPercent(p: Pick<PurchaseDTO, "installments">): number {
  const list = p.installments ?? [];
  return list.length ? round(100 - list.reduce((s, i) => s + i.percent, 0)) : 0;
}

/**
 * Sorties de trésorerie d'un achat : une par tranche (à sa date), plus la part non répartie à la date de l'achat.
 * Sans tranches : tout le montant à la date de l'achat.
 */
export function purchaseOutflows(p: PurchaseDTO): { date: string | null; amount: number; invoiced: boolean }[] {
  // Annulé : seules les tranches déjà facturées restent des sorties réelles.
  if (p.status === "CANCELLED") return installmentLines(p).filter((l) => l.invoiced).map((l) => ({ date: l.date ?? p.date, amount: l.amount, invoiced: true }));
  if (!p.installments?.length) return [{ date: p.date, amount: p.amount, invoiced: p.status === "INVOICED" }];
  const out = installmentLines(p).map((l) => ({ date: l.date ?? p.date, amount: l.amount, invoiced: l.invoiced }));
  const rest = unallocatedPercent(p);
  if (rest > 0.004) out.push({ date: p.date, amount: round((p.amount * rest) / 100), invoiced: false });
  return out;
}

export function summarizePurchases(purchases: PurchaseDTO[], budget: number | null): PurchaseSummary {
  let total = 0;
  let committed = 0;
  let undated = 0;
  let invoiced = 0;
  const cancelled = { count: 0, amount: 0 };
  const byMonth = new Map<string, { amount: number; committed: number }>();
  for (const p of purchases) {
    const amount = effectiveAmount(p);
    if (p.status === "CANCELLED") {
      cancelled.count += 1;
      cancelled.amount += p.amount - amount;
    }
    total += amount;
    // La part facturée d'un achat annulé est dépensée : elle compte comme engagée.
    const isCommitted = COMMITTED_STATUSES.has(p.status) || p.status === "CANCELLED";
    if (isCommitted) committed += amount;
    // Trésorerie : chaque tranche sort à sa propre date.
    for (const o of purchaseOutflows(p)) {
      if (o.invoiced) invoiced += o.amount;
      if (!o.date) {
        undated += o.amount;
        continue;
      }
      const m = o.date.slice(0, 7);
      const cur = byMonth.get(m) ?? { amount: 0, committed: 0 };
      cur.amount += o.amount;
      if (isCommitted) cur.committed += o.amount;
      byMonth.set(m, cur);
    }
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
    invoiced: round(invoiced),
    cancelled: { count: cancelled.count, amount: round(cancelled.amount) },
    months,
  };
}

/** Somme des achats d'une tâche et de toute sa descendance (pour les récapitulatives et le Mind Map). */
export function purchaseTotalsByTask(tasks: TaskDTO[], purchases: PurchaseDTO[]): Map<string, number> {
  const own = new Map<string, number>();
  for (const p of purchases) if (p.taskId) own.set(p.taskId, (own.get(p.taskId) ?? 0) + effectiveAmount(p));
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
