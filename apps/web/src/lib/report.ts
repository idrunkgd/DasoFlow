/**
 * Rapport de statut du projet : calcul des indicateurs (pur, testable) à partir de l'instantané.
 * Le rendu (aperçu HTML, PowerPoint, PDF) est fait par components/report à partir de ces données.
 */
import { parseLocal } from "@dasoflow/engine";
import type { ProjectSnapshot, TaskDTO } from "./model";
import { effectiveAmount, summarizePurchases, type PurchaseSummary } from "./purchases";

export type Rag = "GREEN" | "AMBER" | "RED";
export const RAG_LABEL: Record<Rag, string> = { GREEN: "Vert", AMBER: "Orange", RED: "Rouge" };
export const RAG_COLOR: Record<Rag, string> = { GREEN: "#10B981", AMBER: "#F59E0B", RED: "#E5484D" };

export type ReportSection = "title" | "summary" | "planning" | "workpackages" | "critical" | "budget" | "blockers" | "late" | "risks" | "upcoming";
export const REPORT_SECTIONS: { key: ReportSection; label: string; hint: string }[] = [
  { key: "title", label: "Page de titre", hint: "Projet, date, météo globale" },
  { key: "summary", label: "Synthèse globale", hint: "Indicateurs, météo, faits marquants" },
  { key: "planning", label: "Planning et jalons", hint: "Frise des workpackages, jalons" },
  { key: "workpackages", label: "Un slide par workpackage", hint: "Sélection ci-dessous" },
  { key: "critical", label: "Chemin critique", hint: "Tâches critiques restantes" },
  { key: "budget", label: "Budget et achats", hint: "Budget, engagé, achats par WP" },
  { key: "blockers", label: "Points bloquants", hint: "Tâches bloquées ou avec obstacle" },
  { key: "late", label: "Tâches en retard", hint: "Fin dépassée, non terminées" },
  { key: "risks", label: "Risques", hint: "Risques ouverts les plus élevés" },
  { key: "upcoming", label: "Prochaines échéances", hint: "Tâches de l'horizon choisi" },
];

export interface ReportOptions {
  /** Date du rapport AAAA-MM-JJ (« à date »). */
  date: string;
  /** Horizon des prochaines échéances, en jours calendaires. */
  horizonDays: number;
  sections: Record<ReportSection, boolean>;
  /** Workpackages inclus (null = tous). */
  wpIds: string[] | null;
  /** Météo imposée par le chef de projet (clé "project" ou id du WP). */
  rag: Record<string, Rag | undefined>;
  /** Commentaires : "highlights", "decisions", "next", ou id du WP. */
  comments: Record<string, string | undefined>;
}

export function defaultReportOptions(today: string): ReportOptions {
  return {
    date: today,
    horizonDays: 14,
    sections: { title: true, summary: true, planning: true, workpackages: true, critical: true, budget: true, blockers: true, late: true, risks: true, upcoming: true },
    wpIds: null,
    rag: {},
    comments: {},
  };
}

export interface RiskInput {
  code: string;
  title: string;
  probability: number;
  impact: number;
  status: "OPEN" | "MONITORING" | "MITIGATED" | "CLOSED";
  ownerName: string | null;
  mitigation: string;
}

export interface TaskRow {
  id: string;
  wbs: string;
  name: string;
  wp: string;
  start: string | null;
  finish: string | null;
  baselineFinish: string | null;
  percent: number;
  slackDays: number | null;
  daysLate: number;
  who: string;
  status: { name: string; color: string } | null;
  blocker: string;
  critical: boolean;
  milestone: boolean;
  done: boolean;
}

export interface ScopeStats {
  progress: number;
  expected: number;
  start: string | null;
  finish: string | null;
  baselineFinish: string | null;
  /** Écart de fin vs baseline (jours calendaires, + = retard), nul sans baseline. */
  varianceDays: number | null;
  total: number;
  done: number;
  late: number;
  lateCritical: number;
  blocked: number;
  critical: number;
  rag: Rag;
  ragAuto: Rag;
  reasons: string[];
}

export interface WorkpackageReport extends ScopeStats {
  id: string;
  wbs: string;
  name: string;
  deliverables: { id: string; wbs: string; name: string; percent: number; finish: string | null; late: boolean; critical: boolean; status: { name: string; color: string } | null }[];
  lateTasks: TaskRow[];
  blockedTasks: TaskRow[];
  upcoming: TaskRow[];
  purchases: number;
  comment: string;
}

export interface ReportData {
  asOf: string;
  date: string;
  horizonEnd: string;
  project: { name: string; code: string; client: string; manager: string; currency: string; levelName: string; structureLevels: string[] };
  global: ScopeStats;
  workpackages: WorkpackageReport[];
  /** Tous les WP (pour la frise et la synthèse), y compris ceux non retenus pour un slide dédié. */
  allWorkpackages: WorkpackageReport[];
  milestones: TaskRow[];
  critical: TaskRow[];
  late: TaskRow[];
  blockers: TaskRow[];
  upcoming: TaskRow[];
  risks: (RiskInput & { score: number })[];
  purchases: PurchaseSummary & { byWp: { name: string; amount: number; committed: number }[]; recent: { date: string | null; name: string; supplier: string; status: string; amount: number }[] };
  cost: { budget: number | null; cost: number };
  hasBaseline: boolean;
  comments: ReportOptions["comments"];
}

const pad = (n: number) => String(n).padStart(2, "0");
export function todayIso(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function addDays(date: string, n: number) {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const js = new Date(y, m - 1, d + n);
  return todayIso(js);
}

/** Moment « à date » : maintenant si le rapport est du jour, sinon fin de journée. */
export function asOfFor(date: string, now = new Date()) {
  return date === todayIso(now) ? `${date}T${pad(now.getHours())}:${pad(now.getMinutes())}` : `${date}T23:59`;
}

function expectedPercent(leaves: TaskDTO[], asOf: string) {
  const total = leaves.reduce((s, t) => s + t.durationMin, 0);
  if (!total) return 0;
  const n = parseLocal(asOf);
  return (
    leaves.reduce((s, t) => {
      if (!t.start || !t.finish) return s;
      if (t.finish <= asOf) return s + t.durationMin * 100;
      if (t.start >= asOf) return s;
      const a = parseLocal(t.start);
      const b = parseLocal(t.finish);
      return s + t.durationMin * ((n - a) / Math.max(1, b - a)) * 100;
    }, 0) / total
  );
}
function actualPercent(leaves: TaskDTO[]) {
  const total = leaves.reduce((s, t) => s + t.durationMin, 0);
  if (!total) return leaves.length ? (leaves.filter((t) => t.percentComplete >= 100).length / leaves.length) * 100 : 0;
  return leaves.reduce((s, t) => s + t.durationMin * t.percentComplete, 0) / total;
}
const calDays = (a: string, b: string) => Math.round((parseLocal(a.slice(0, 10) + "T00:00") - parseLocal(b.slice(0, 10) + "T00:00")) / 1440);

/** Météo automatique d'un périmètre, avec ses raisons (affichées sur les slides). */
export function autoRag(s: { progress: number; expected: number; varianceDays: number | null; late: number; lateCritical: number; blocked: number; overBudget?: boolean }): { rag: Rag; reasons: string[] } {
  const reasons: string[] = [];
  let rag: Rag = "GREEN";
  const up = (r: Rag) => {
    if (r === "RED" || (r === "AMBER" && rag === "GREEN")) rag = r;
  };
  const gap = s.expected - s.progress;
  if (s.lateCritical > 0) {
    up("RED");
    reasons.push(`${s.lateCritical} tâche${s.lateCritical > 1 ? "s" : ""} critique${s.lateCritical > 1 ? "s" : ""} en retard`);
  }
  if (s.varianceDays !== null && s.varianceDays > 5) {
    up("RED");
    reasons.push(`Fin glissée de ${s.varianceDays} j vs baseline`);
  } else if (s.varianceDays !== null && s.varianceDays > 0) {
    up("AMBER");
    reasons.push(`Fin glissée de ${s.varianceDays} j vs baseline`);
  }
  if (s.overBudget) {
    up("RED");
    reasons.push("Budget achats dépassé");
  }
  if (gap > 20) {
    up("RED");
    reasons.push(`Avancement ${Math.round(gap)} pts sous l'attendu`);
  } else if (gap > 10) {
    up("AMBER");
    reasons.push(`Avancement ${Math.round(gap)} pts sous l'attendu`);
  }
  const lateOther = s.late - s.lateCritical;
  if (lateOther > 0) {
    up("AMBER");
    reasons.push(`${lateOther} tâche${lateOther > 1 ? "s" : ""} en retard`);
  }
  if (s.blocked > 0) {
    up("AMBER");
    reasons.push(`${s.blocked} point${s.blocked > 1 ? "s" : ""} bloquant${s.blocked > 1 ? "s" : ""}`);
  }
  if (!reasons.length) reasons.push("Avancement conforme, aucun retard ni blocage");
  return { rag, reasons };
}

export function buildReport(
  snap: ProjectSnapshot,
  opts: ReportOptions,
  extra: { baseline: Map<string, string | null> | null; risks: RiskInput[]; now?: Date },
): ReportData {
  const asOf = asOfFor(opts.date, extra.now);
  const horizonEnd = `${addDays(opts.date, Math.max(1, opts.horizonDays))}T23:59`;
  const byId = new Map(snap.tasks.map((t) => [t.id, t]));
  const children = new Map<string | null, TaskDTO[]>();
  for (const t of snap.tasks) {
    const k = t.parentId ?? null;
    if (!children.has(k)) children.set(k, []);
    children.get(k)!.push(t);
  }
  for (const list of children.values()) list.sort((a, b) => a.order - b.order);
  const rootOf = (t: TaskDTO) => {
    let cur = t;
    while (cur.parentId && byId.has(cur.parentId)) cur = byId.get(cur.parentId)!;
    return cur;
  };
  const descendants = (id: string): TaskDTO[] => {
    const out: TaskDTO[] = [];
    const stack = [...(children.get(id) ?? [])];
    while (stack.length) {
      const t = stack.pop()!;
      out.push(t);
      stack.push(...(children.get(t.id) ?? []));
    }
    return out;
  };
  const statusById = new Map(snap.statuses.map((s) => [s.id, s]));
  const blockedStatus = new Set(snap.statuses.filter((s) => s.category === "BLOCKED").map((s) => s.id));
  const resById = new Map(snap.resources.map((r) => [r.id, r]));
  const whoOf = (id: string) =>
    snap.assignments
      .filter((a) => a.taskId === id)
      .map((a) => resById.get(a.resourceId)?.name)
      .filter(Boolean)
      .join(", ");
  const baseline = extra.baseline;
  const isDone = (t: TaskDTO) => (t.isSummary ? t.rolledPercent : t.percentComplete) >= 100;
  const isLateAt = (t: TaskDTO) => !!t.finish && !isDone(t) && t.finish < asOf;
  const isBlocked = (t: TaskDTO) => !isDone(t) && ((!!t.statusId && blockedStatus.has(t.statusId)) || t.blockers.trim().length > 0);
  const mpd = 480;

  const row = (t: TaskDTO): TaskRow => {
    const st = t.statusId ? statusById.get(t.statusId) : undefined;
    return {
      id: t.id,
      wbs: t.wbs,
      name: t.name || "Sans nom",
      wp: t.parentId ? rootOf(t).name : "",
      start: t.start,
      finish: t.finish,
      baselineFinish: baseline?.get(t.id) ?? null,
      percent: Math.round(t.isSummary ? t.rolledPercent : t.percentComplete),
      slackDays: t.totalSlackMin === null ? null : Math.round((t.totalSlackMin / mpd) * 10) / 10,
      daysLate: t.finish && isLateAt(t) ? Math.max(1, calDays(asOf, t.finish)) : 0,
      who: whoOf(t.id),
      status: st ? { name: st.name, color: st.color } : null,
      blocker: t.blockers.trim(),
      critical: t.critical,
      milestone: t.isMilestone,
      done: isDone(t),
    };
  };

  const scope = (leaves: TaskDTO[], summary: TaskDTO | null, key: string, overBudget = false): ScopeStats => {
    const progress = summary ? summary.rolledPercent : actualPercent(leaves);
    const expected = expectedPercent(leaves, asOf);
    const late = leaves.filter(isLateAt);
    const starts = leaves.map((t) => t.start).filter(Boolean) as string[];
    const finishes = leaves.map((t) => t.finish).filter(Boolean) as string[];
    const start = summary?.start ?? (starts.length ? starts.reduce((a, b) => (a < b ? a : b)) : null);
    const finish = summary?.finish ?? (finishes.length ? finishes.reduce((a, b) => (a > b ? a : b)) : null);
    let baselineFinish: string | null = null;
    if (baseline) {
      if (summary) baselineFinish = baseline.get(summary.id) ?? null;
      else {
        for (const t of leaves) {
          const b = baseline.get(t.id);
          if (b && (!baselineFinish || b > baselineFinish)) baselineFinish = b;
        }
      }
    }
    const varianceDays = baselineFinish && finish ? calDays(finish, baselineFinish) : null;
    const stats = {
      progress,
      expected,
      varianceDays,
      late: late.length,
      lateCritical: late.filter((t) => t.critical).length,
      blocked: leaves.filter(isBlocked).length,
      overBudget,
    };
    const auto = autoRag(stats);
    return {
      ...stats,
      start,
      finish,
      baselineFinish,
      total: leaves.length,
      done: leaves.filter(isDone).length,
      critical: leaves.filter((t) => t.critical && !isDone(t)).length,
      ragAuto: auto.rag,
      rag: opts.rag[key] ?? auto.rag,
      reasons: auto.reasons,
    };
  };

  const leaves = snap.tasks.filter((t) => !t.isSummary);
  const purchaseSummary = summarizePurchases(snap.purchases, snap.project.purchaseBudget);
  const global = scope(leaves, null, "project", purchaseSummary.overBudget);
  if (snap.projectFinish) global.finish = snap.projectFinish;

  const purchaseRoot = (taskId: string | null) => {
    const t = taskId ? byId.get(taskId) : undefined;
    return t ? rootOf(t) : null;
  };
  const roots = children.get(null) ?? [];
  const wpRoots = roots.some((t) => t.isSummary) ? roots.filter((t) => t.isSummary) : [];
  const byOrder = (a: TaskRow, b: TaskRow) => (a.finish ?? "").localeCompare(b.finish ?? "");

  const allWorkpackages: WorkpackageReport[] = wpRoots.map((wp) => {
    const desc = descendants(wp.id);
    const wl = desc.filter((t) => !t.isSummary);
    const st = scope(wl, wp, wp.id);
    return {
      ...st,
      id: wp.id,
      wbs: wp.wbs,
      name: wp.name || "Sans nom",
      deliverables: (children.get(wp.id) ?? []).map((d) => {
        const s = d.statusId ? statusById.get(d.statusId) : undefined;
        return {
          id: d.id,
          wbs: d.wbs,
          name: d.name || "Sans nom",
          percent: Math.round(d.isSummary ? d.rolledPercent : d.percentComplete),
          finish: d.finish,
          late: isLateAt(d),
          critical: d.critical,
          status: s ? { name: s.name, color: s.color } : null,
        };
      }),
      lateTasks: wl.filter(isLateAt).map(row).sort((a, b) => b.daysLate - a.daysLate),
      blockedTasks: wl.filter(isBlocked).map(row),
      upcoming: wl
        .filter((t) => !isDone(t) && t.start && t.finish && ((t.start >= asOf && t.start <= horizonEnd) || (t.finish >= asOf && t.finish <= horizonEnd)))
        .map(row)
        .sort(byOrder),
      purchases: snap.purchases.filter((p) => purchaseRoot(p.taskId)?.id === wp.id).reduce((s, p) => s + effectiveAmount(p), 0),
      comment: opts.comments[wp.id] ?? "",
    };
  });
  const wanted = opts.wpIds ? new Set(opts.wpIds) : null;

  const byWp = new Map<string, { name: string; amount: number; committed: number }>();
  for (const p of snap.purchases) {
    const r = purchaseRoot(p.taskId);
    const key = r?.id ?? "__project";
    const cur = byWp.get(key) ?? { name: r ? `${r.wbs} ${r.name}` : "Projet (non rattaché)", amount: 0, committed: 0 };
    const amt = effectiveAmount(p);
    cur.amount += amt;
    if (p.status !== "PLANNED") cur.committed += amt;
    byWp.set(key, cur);
  }
  const statusLabel: Record<string, string> = { PLANNED: "Prévu", ORDERED: "Commandé", RECEIVED: "Reçu", INVOICED: "Facturé", CANCELLED: "Annulé" };
  const manager = snap.members.find((m) => m.userId === snap.project.managerId)?.name ?? "";

  return {
    asOf,
    date: opts.date,
    horizonEnd,
    project: {
      name: snap.project.name,
      code: snap.project.code,
      client: snap.project.clientName ?? "",
      manager,
      currency: snap.project.currency,
      levelName: snap.project.structure.levels[0] ?? "Workpackage",
      structureLevels: snap.project.structure.levels,
    },
    global,
    workpackages: allWorkpackages.filter((w) => !wanted || wanted.has(w.id)),
    allWorkpackages,
    milestones: leaves.filter((t) => t.isMilestone).map(row).sort(byOrder),
    critical: leaves.filter((t) => t.critical && !isDone(t)).map(row).sort((a, b) => (a.start ?? "").localeCompare(b.start ?? "")),
    late: leaves.filter(isLateAt).map(row).sort((a, b) => b.daysLate - a.daysLate),
    blockers: leaves.filter(isBlocked).map(row),
    upcoming: leaves
      .filter((t) => !isDone(t) && t.start && t.finish && ((t.start >= asOf && t.start <= horizonEnd) || (t.finish >= asOf && t.finish <= horizonEnd)))
      .map(row)
      .sort(byOrder),
    risks: extra.risks
      .filter((r) => r.status !== "CLOSED")
      .map((r) => ({ ...r, score: r.probability * r.impact }))
      .sort((a, b) => b.score - a.score),
    purchases: {
      ...purchaseSummary,
      byWp: [...byWp.values()].sort((a, b) => b.amount - a.amount),
      recent: [...snap.purchases]
        .sort((a, b) => (b.date ?? "9999").localeCompare(a.date ?? "9999"))
        .map((p) => ({ date: p.date, name: p.name, supplier: p.supplier, status: statusLabel[p.status] ?? p.status, amount: p.amount })),
    },
    cost: { budget: snap.project.budget, cost: roots.reduce((s, t) => s + t.cost, 0) },
    hasBaseline: !!baseline,
    comments: opts.comments,
  };
}
