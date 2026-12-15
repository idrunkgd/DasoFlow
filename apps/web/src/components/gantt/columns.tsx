"use client";

import { formatLag } from "@dasoflow/engine";
import { AlertTriangle, Diamond } from "lucide-react";
import type { MessageKey } from "@/lib/i18n";
import {
  CONSTRAINT_LABELS,
  MODE_LABELS,
  parseDurationInput,
  parseWorkInput,
  predecessorOps,
  predecessorText,
  resourceText,
  successorText,
  TYPE_LABELS,
  durationSettings,
} from "@/lib/client/fields";
import type { ProjectSnapshot, TaskDTO, TaskFields } from "@/lib/model";
import type { Op } from "@/lib/ops";
import { formatDays, formatHours, formatMoney, formatWall } from "@/lib/utils";

export type EditorKind = "text" | "duration" | "work" | "date" | "select" | "percent" | "predecessors" | "resources" | "number" | "checkbox";

export interface ColumnCtx {
  snap: ProjectSnapshot;
  locale: "fr" | "en";
  /** Mode expert : affiche les indicateurs avancés (durée estimée « ? »…). */
  expert?: boolean;
}

export interface ColumnDef {
  key: string;
  label: MessageKey;
  width: number;
  align?: "left" | "right" | "center";
  /** Rendu de la cellule. */
  render: (t: TaskDTO, ctx: ColumnCtx) => React.ReactNode;
  /** Valeur initiale de l'éditeur. */
  value?: (t: TaskDTO, ctx: ColumnCtx) => string;
  editor?: EditorKind;
  options?: (ctx: ColumnCtx) => { value: string; label: string }[];
  /** Éditable pour cette tâche ? */
  editable?: (t: TaskDTO) => boolean;
  commit?: (t: TaskDTO, v: string, ctx: ColumnCtx) => Op[] | string;
  /** Capacité requise ("track" pour le suivi, "plan" par défaut). */
  cap?: "track" | "plan";
  /** Info-bulle affichée au survol de la cellule (null = aucune). */
  tooltip?: (t: TaskDTO, ctx: ColumnCtx) => React.ReactNode | null;
}

const LINK_LABEL: Record<string, string> = { FS: "Fin → Début", SS: "Début → Début", FF: "Fin → Fin", SF: "Début → Fin" };

/** Liste lisible des prédécesseurs (ou successeurs) d'une tâche, pour l'info-bulle. */
function depTip(snap: ProjectSnapshot, taskId: string, dir: "pred" | "succ", locale: "fr" | "en"): React.ReactNode | null {
  const byId = new Map(snap.tasks.map((t) => [t.id, t]));
  const s = durationSettings(snap);
  const deps = snap.dependencies
    .filter((d) => (dir === "pred" ? d.successorId : d.predecessorId) === taskId)
    .map((d) => ({ d, o: byId.get(dir === "pred" ? d.predecessorId : d.successorId) }))
    .filter((x): x is { d: (typeof snap.dependencies)[number]; o: TaskDTO } => !!x.o)
    .sort((a, b) => a.o.num - b.o.num);
  if (!deps.length) return null;
  return (
    <div className="space-y-1">
      <div className="text-[10.5px] font-semibold uppercase tracking-wide text-muted">{dir === "pred" ? "Prédécesseurs" : "Successeurs"}</div>
      {deps.map(({ d, o }) => (
        <div key={d.id} className="flex items-baseline gap-2">
          <span className="tabular text-muted w-9 shrink-0 text-right">{o.num}</span>
          <span className="min-w-0">
            <span className="font-medium">{o.name || "Sans nom"}</span>
            <span className="text-muted">
              {" · "}
              {LINK_LABEL[d.type] ?? d.type}
              {d.lagMin !== 0 ? ` ${formatLag(d.lagMin, s, locale)}` : ""}
              {o.finish && dir === "pred" ? ` · fin ${formatWall(o.finish, false, locale)}` : ""}
              {o.start && dir === "succ" ? ` · début ${formatWall(o.start, false, locale)}` : ""}
            </span>
          </span>
        </div>
      ))}
    </div>
  );
}

const leaf = (t: TaskDTO) => !t.isSummary;
const day = (v: string | null) => (v ? v.slice(0, 10) : "");
const upd = (t: TaskDTO, patch: Partial<TaskFields>): Op[] => [{ op: "task.update", id: t.id, patch }];
const slack = (m: number | null) => (m === null ? "" : formatDays(m));

function resourceOps(snap: ProjectSnapshot, t: TaskDTO, v: string): Op[] | string {
  const wanted = new Map<string, number>();
  for (const part of v.split(/[;,]/).map((x) => x.trim()).filter(Boolean)) {
    const m = /^(.*?)\s*(?:\[\s*(\d+(?:[.,]\d+)?)\s*%?\s*\])?$/.exec(part)!;
    const name = m[1]!.toLowerCase();
    const r = snap.resources.find((x) => x.name.toLowerCase() === name || x.initials.toLowerCase() === name) ?? snap.resources.find((x) => x.name.toLowerCase().startsWith(name));
    if (!r) return `Ressource inconnue : ${m[1]}`;
    wanted.set(r.id, m[2] ? Number(m[2].replace(",", ".")) / 100 : 1);
  }
  const ops: Op[] = [];
  const cur = snap.assignments.filter((a) => a.taskId === t.id);
  for (const a of cur) if (!wanted.has(a.resourceId)) ops.push({ op: "assign.remove", taskId: t.id, resourceId: a.resourceId });
  for (const [rid, u] of wanted) {
    const a = cur.find((x) => x.resourceId === rid);
    if (!a || Math.abs(a.units - u) > 1e-6) ops.push({ op: "assign.set", taskId: t.id, resourceId: rid, units: u });
  }
  return ops;
}

export const COLUMNS: ColumnDef[] = [
  { key: "num", label: "col.id", width: 44, align: "right", render: (t) => <span className="text-muted tabular">{t.num}</span> },
  { key: "wbs", label: "col.wbs", width: 58, render: (t) => <span className="font-mono text-[11px] text-fg-2">{t.wbs}</span> },
  {
    key: "name",
    label: "col.name",
    width: 300,
    editor: "text",
    value: (t) => t.name,
    commit: (t, v) => upd(t, { name: v.trim() || t.name }),
    render: (t) => (
      <span className="flex items-center gap-1 min-w-0">
        {t.isMilestone && <Diamond className="size-3 shrink-0 text-fg-2" fill="currentColor" />}
        <span className={`truncate ${t.isSummary ? "font-semibold" : ""}`}>{t.name || <span className="text-muted italic">Sans nom</span>}</span>
        {t.conflicts.length > 0 && <AlertTriangle className="size-3 shrink-0 text-warning" aria-label={t.conflicts.join(" · ")} />}
      </span>
    ),
  },
  {
    key: "mode",
    label: "col.mode",
    width: 96,
    editor: "select",
    editable: leaf,
    options: () => Object.entries(MODE_LABELS).map(([value, label]) => ({ value, label })),
    value: (t) => t.mode,
    commit: (t, v) => upd(t, { mode: v as TaskDTO["mode"] }),
    render: (t) => <span className="text-fg-2">{MODE_LABELS[t.mode]}</span>,
  },
  {
    key: "type",
    label: "col.type",
    width: 104,
    editor: "select",
    editable: leaf,
    options: () => Object.entries(TYPE_LABELS).map(([value, label]) => ({ value, label })),
    value: (t) => t.type,
    commit: (t, v) => upd(t, { type: v as TaskDTO["type"] }),
    render: (t) => (t.isSummary ? "" : <span className="text-fg-2">{TYPE_LABELS[t.type]}</span>),
  },
  {
    key: "effortDriven",
    label: "col.effortDriven",
    width: 70,
    align: "center",
    editor: "checkbox",
    editable: (t) => leaf(t) && t.type !== "FIXED_WORK",
    commit: (t) => upd(t, { effortDriven: !t.effortDriven }),
    render: (t) => (t.isSummary ? "" : t.effortDriven ? "Oui" : "Non"),
  },
  {
    key: "duration",
    label: "col.duration",
    width: 72,
    align: "right",
    editor: "duration",
    editable: leaf,
    value: (t) => formatDays(t.durationMin),
    commit: (t, v, { snap }) => {
      const m = parseDurationInput(snap, v);
      return m === null ? "Durée invalide (ex. 5j, 3h, 2sem)" : [{ op: "task.work", id: t.id, field: "duration", value: m }];
    },
    render: (t, { expert }) => (
      <span className="tabular">
        {t.isSummary ? formatDays(t.computedDurationMin) : t.mode === "UNSCHEDULED" && t.durationEstimated ? "" : formatDays(t.durationMin)}
        {expert && !t.isSummary && t.durationEstimated && t.mode !== "UNSCHEDULED" ? "?" : ""}
      </span>
    ),
  },
  {
    key: "work",
    label: "col.work",
    width: 72,
    align: "right",
    editor: "work",
    editable: leaf,
    value: (t) => formatHours(t.computedWorkMin),
    commit: (t, v) => {
      const m = parseWorkInput(v);
      return m === null ? "Travail invalide (ex. 80h, 10j)" : [{ op: "task.work", id: t.id, field: "work", value: m }];
    },
    render: (t) => <span className="tabular">{t.computedWorkMin ? formatHours(t.computedWorkMin) : ""}</span>,
  },
  {
    key: "actualWork",
    label: "col.actualWork",
    width: 80,
    align: "right",
    render: (t) => <span className="tabular text-fg-2">{t.computedWorkMin ? formatHours(t.computedWorkMin - t.remainingWorkMin) : ""}</span>,
  },
  {
    key: "remainingWork",
    label: "col.remainingWork",
    width: 80,
    align: "right",
    render: (t) => <span className="tabular text-fg-2">{t.computedWorkMin ? formatHours(t.remainingWorkMin) : ""}</span>,
  },
  {
    key: "start",
    label: "col.start",
    width: 84,
    align: "right",
    editor: "date",
    editable: leaf,
    value: (t) => day(t.start),
    commit: (t, v) =>
      !v ? [] : t.mode === "MANUAL" ? upd(t, { manualStart: `${v}T08:00` }) : upd(t, { constraintType: "SNET", constraintDate: `${v}T08:00` }),
    render: (t, { locale }) => <span className="tabular">{formatWall(t.start, false, locale)}</span>,
  },
  {
    key: "finish",
    label: "col.finish",
    width: 84,
    align: "right",
    editor: "date",
    editable: leaf,
    value: (t) => day(t.finish),
    commit: (t, v) =>
      !v ? [] : t.mode === "MANUAL" ? upd(t, { manualFinish: `${v}T17:00` }) : upd(t, { constraintType: "FNET", constraintDate: `${v}T17:00` }),
    render: (t, { locale }) => <span className="tabular">{formatWall(t.finish, false, locale)}</span>,
  },
  {
    key: "actualStart",
    label: "col.actualStart",
    width: 84,
    align: "right",
    editor: "date",
    cap: "track",
    editable: leaf,
    value: (t) => day(t.actualStart),
    commit: (t, v) => upd(t, { actualStart: v ? `${v}T08:00` : null }),
    render: (t, { locale }) => <span className="tabular">{formatWall(t.actualStart, false, locale)}</span>,
  },
  {
    key: "actualFinish",
    label: "col.actualFinish",
    width: 84,
    align: "right",
    editor: "date",
    cap: "track",
    editable: leaf,
    value: (t) => day(t.actualFinish),
    commit: (t, v) => upd(t, { actualFinish: v ? `${v}T17:00` : null }),
    render: (t, { locale }) => <span className="tabular">{formatWall(t.actualFinish, false, locale)}</span>,
  },
  {
    key: "predecessors",
    label: "col.predecessors",
    width: 110,
    editor: "predecessors",
    value: (t, { snap, locale }) => predecessorText(snap, t.id, locale),
    commit: (t, v, { snap }) => {
      try {
        return predecessorOps(snap, t.id, v);
      } catch (e) {
        return (e as Error).message;
      }
    },
    render: (t, { snap, locale }) => <span className="tabular text-fg-2">{predecessorText(snap, t.id, locale)}</span>,
    tooltip: (t, { snap, locale }) => depTip(snap, t.id, "pred", locale),
  },
  {
    key: "successors",
    label: "col.successors",
    width: 100,
    render: (t, { snap, locale }) => <span className="tabular text-fg-2">{successorText(snap, t.id, locale)}</span>,
    tooltip: (t, { snap, locale }) => depTip(snap, t.id, "succ", locale),
  },
  {
    key: "resources",
    label: "col.resources",
    width: 170,
    editor: "resources",
    editable: leaf,
    value: (t, { snap }) => resourceText(snap, t.id),
    commit: (t, v, { snap }) => resourceOps(snap, t, v),
    render: (t, { snap }) => <span className="text-fg-2 truncate">{resourceText(snap, t.id)}</span>,
  },
  {
    key: "units",
    label: "col.units",
    width: 70,
    align: "right",
    render: (t, { snap }) => {
      const u = snap.assignments.filter((a) => a.taskId === t.id).reduce((s, a) => s + a.units, 0);
      return u ? <span className="tabular">{Math.round(u * 100)} %</span> : "";
    },
  },
  {
    key: "percent",
    label: "col.percent",
    width: 70,
    align: "right",
    editor: "percent",
    cap: "track",
    editable: leaf,
    value: (t) => String(Math.round(t.percentComplete)),
    commit: (t, v) => {
      const n = Number(v.replace("%", "").replace(",", ".").trim());
      return Number.isFinite(n) && n >= 0 && n <= 100 ? upd(t, { percentComplete: n }) : "Valeur entre 0 et 100";
    },
    render: (t) => <span className="tabular">{Math.round(t.isSummary ? t.rolledPercent : t.percentComplete)} %</span>,
  },
  {
    key: "status",
    label: "col.status",
    width: 104,
    editor: "select",
    cap: "track",
    editable: leaf,
    options: ({ snap }) => [{ value: "", label: "—" }, ...snap.statuses.map((s) => ({ value: s.id, label: s.name }))],
    value: (t) => t.statusId ?? "",
    commit: (t, v) => upd(t, { statusId: v || null }),
    render: (t, { snap }) => {
      const s = snap.statuses.find((x) => x.id === t.statusId);
      return s ? (
        <span className="chip" style={{ background: `color-mix(in srgb, ${s.color} 14%, transparent)`, color: s.color }}>
          {s.name}
        </span>
      ) : (
        ""
      );
    },
  },
  {
    key: "priority",
    label: "col.priority",
    width: 64,
    align: "right",
    editor: "number",
    value: (t) => String(t.priority),
    commit: (t, v) => {
      const n = Math.round(Number(v));
      return Number.isFinite(n) && n >= 0 && n <= 1000 ? upd(t, { priority: n }) : "Priorité entre 0 et 1000";
    },
    render: (t) => <span className="tabular text-fg-2">{t.priority}</span>,
  },
  {
    key: "totalSlack",
    label: "col.totalSlack",
    width: 80,
    align: "right",
    render: (t) => <span className={`tabular ${t.totalSlackMin !== null && t.totalSlackMin < 0 ? "text-danger" : "text-fg-2"}`}>{slack(t.totalSlackMin)}</span>,
  },
  { key: "freeSlack", label: "col.freeSlack", width: 76, align: "right", render: (t) => <span className="tabular text-fg-2">{slack(t.freeSlackMin)}</span> },
  {
    key: "constraint",
    label: "col.constraint",
    width: 140,
    editor: "select",
    editable: leaf,
    options: () => Object.entries(CONSTRAINT_LABELS).map(([value, label]) => ({ value, label })),
    value: (t) => t.constraintType,
    commit: (t, v) => upd(t, { constraintType: v as TaskDTO["constraintType"], constraintDate: ["ASAP", "ALAP"].includes(v) ? null : (t.constraintDate ?? t.start) }),
    render: (t) => (t.isSummary ? "" : <span className="text-fg-2">{CONSTRAINT_LABELS[t.constraintType]}</span>),
  },
  {
    key: "constraintDate",
    label: "col.constraintDate",
    width: 92,
    align: "right",
    editor: "date",
    editable: (t) => leaf(t) && !["ASAP", "ALAP"].includes(t.constraintType),
    value: (t) => day(t.constraintDate),
    commit: (t, v) => upd(t, { constraintDate: v ? `${v}T${t.constraintType.startsWith("F") || t.constraintType === "MFO" ? "17:00" : "08:00"}` : null }),
    render: (t, { locale }) => <span className="tabular text-fg-2">{formatWall(t.constraintDate, false, locale)}</span>,
  },
  {
    key: "deadline",
    label: "col.deadline",
    width: 84,
    align: "right",
    editor: "date",
    value: (t) => day(t.deadline),
    commit: (t, v) => upd(t, { deadline: v ? `${v}T17:00` : null }),
    render: (t, { locale }) => <span className={`tabular ${t.deadline && t.finish && t.finish > t.deadline ? "text-danger" : "text-fg-2"}`}>{formatWall(t.deadline, false, locale)}</span>,
  },
  { key: "lateStart", label: "col.lateStart", width: 92, align: "right", render: (t, { locale }) => <span className="tabular text-fg-2">{formatWall(t.lateStart, false, locale)}</span> },
  { key: "lateFinish", label: "col.lateFinish", width: 92, align: "right", render: (t, { locale }) => <span className="tabular text-fg-2">{formatWall(t.lateFinish, false, locale)}</span> },
  {
    key: "cost",
    label: "col.cost",
    width: 90,
    align: "right",
    render: (t, { snap }) => <span className="tabular text-fg-2">{t.cost ? formatMoney(t.cost, snap.project.currency) : ""}</span>,
  },
  {
    key: "labels",
    label: "col.labels",
    width: 120,
    render: (t, { snap }) => (
      <span className="flex gap-1 overflow-hidden">
        {snap.taskLabels
          .filter((l) => l.taskId === t.id)
          .map((l) => snap.labels.find((x) => x.id === l.labelId))
          .filter(Boolean)
          .map((l) => (
            <span key={l!.id} className="chip text-white" style={{ background: l!.color }}>
              {l!.name}
            </span>
          ))}
      </span>
    ),
  },
];

export const COLUMN_BY_KEY = new Map(COLUMNS.map((c) => [c.key, c]));

export const DEFAULT_VISIBLE = ["num", "wbs", "name", "duration", "start", "finish", "predecessors", "resources", "percent"];
