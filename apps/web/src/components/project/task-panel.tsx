"use client";

import { describeDep } from "@/lib/deps";
import { AlertTriangle, Diamond, Plus, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useUI } from "@/components/providers";
import {
  CONSTRAINT_LABELS,
  MODE_LABELS,
  parseDurationInput,
  parseWorkInput,
  predecessorOps,
  predecessorText,
  successorText,
  TYPE_LABELS,
} from "@/lib/client/fields";
import { Checklist } from "./checklist";
import { TaskComments } from "./task-comments";
import { useProject } from "@/lib/client/store";
import { levelName, type TaskDTO, type TaskFields } from "@/lib/model";
import { cn, formatDays, formatHours, formatMoney, formatWall } from "@/lib/utils";

/** Champ texte validé à la perte de focus ou sur Entrée. */
export function CommitInput({
  value,
  onCommit,
  className,
  placeholder,
  disabled,
  type = "text",
  list,
  inputRef,
  advance,
}: {
  value: string;
  onCommit: (v: string) => void;
  className?: string;
  placeholder?: string;
  disabled?: boolean;
  type?: string;
  list?: string;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  /** Entrée : valide puis passe au champ suivant du formulaire. */
  advance?: boolean;
}) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return (
    <input
      ref={inputRef}
      list={list}
      type={type}
      className={cn(!className?.includes("cell-input") && "input", className)}
      value={v}
      placeholder={placeholder}
      disabled={disabled}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => v !== value && onCommit(v)}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          const el = e.target as HTMLInputElement;
          if (advance) {
            const scope = el.closest("[data-form-scope]");
            const fields = scope ? [...scope.querySelectorAll<HTMLElement>("input:not([disabled]),select:not([disabled]),textarea:not([disabled])")] : [];
            const next = fields[fields.indexOf(el) + 1];
            if (next) return next.focus();
          }
          el.blur();
        }
        if (e.key === "Escape") {
          setV(value);
          (e.target as HTMLInputElement).blur();
        }
      }}
    />
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[112px_1fr] items-center gap-2 min-h-8">
      <span className="text-[11.5px] text-muted">{label}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

export function TaskPanel() {
  const { locale, expert } = useUI();
  const openId = useProject((s) => s.openTaskId);
  const openTask = useProject((s) => s.openTask);
  const snap = useProject((s) => s.snap)!;
  const dispatch = useProject((s) => s.dispatch);
  const canPlan = useProject((s) => s.caps.includes("plan"));
  const [newRes, setNewRes] = useState("");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && openId && !(e.target as HTMLElement)?.closest?.("input,textarea,select")) openTask(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openId, openTask]);

  const t = snap.tasks.find((x) => x.id === openId);
  if (!openId || !t) return null;

  const update = (patch: Partial<TaskFields>) => dispatch([{ op: "task.update", id: t.id, patch }]);
  const assignments = snap.assignments.filter((a) => a.taskId === t.id);
  const status = snap.statuses.find((s) => s.id === t.statusId);
  const dateInput = (v: string | null) => (v ? v.slice(0, 10) : "");
  const setDate = (k: keyof TaskFields, v: string, hour = "08:00") => update({ [k]: v ? `${v}T${hour}` : null } as Partial<TaskFields>);

  return (
    <aside className="no-print w-[380px] shrink-0 border-l border-line bg-surface flex flex-col animate-in" aria-label="Détail de la tâche">
      <div className="h-10 flex items-center gap-2 px-3 border-b border-line">
        <span className="chip bg-brand-soft text-brand">{levelName(snap.project.structure, t.outlineLevel)}</span>
        <span className="font-mono text-[11px] text-muted">
          #{t.num} · {t.wbs}
        </span>
        {t.critical && expert && <span className="chip bg-danger/10 text-danger">Critique</span>}
        {t.isSummary && expert && <span className="chip bg-surface-2 text-fg-2">Récapitulative</span>}
        {t.isMilestone && (
          <span className="chip bg-surface-2 text-fg-2">
            <Diamond className="size-3" /> Jalon
          </span>
        )}
        <button className="btn-icon ml-auto" onClick={() => openTask(null)} title="Fermer (Échap)">
          <X className="size-4" />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto scroll-thin p-3 space-y-4">
        {!expert ? (
          <SimpleTaskBody task={t} />
        ) : (
        <>
        <CommitInput value={t.name} onCommit={(name) => update({ name })} className="h-9 text-[14px] font-medium" placeholder="Nom de la tâche" />

        {t.conflicts.length > 0 && expert && (
          <div className="rounded border border-warning/40 bg-warning/5 p-2 text-[12px] space-y-1">
            {t.conflicts.map((c, i) => (
              <p key={i} className="flex gap-1.5">
                <AlertTriangle className="size-3.5 text-warning shrink-0 mt-px" /> {c}
              </p>
            ))}
          </div>
        )}

        <section className="space-y-1">
          <Row label="Statut">
            <select className="input" value={t.statusId ?? ""} onChange={(e) => update({ statusId: e.target.value || null })}>
              <option value="">—</option>
              {snap.statuses.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </Row>
          <Row label="% achevé">
            <div className="flex items-center gap-2">
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={t.isSummary ? t.rolledPercent : t.percentComplete}
                disabled={t.isSummary}
                onChange={(e) => update({ percentComplete: Number(e.target.value) })}
                className="flex-1 accent-[var(--brand)]"
              />
              <span className="tabular w-10 text-right">{Math.round(t.isSummary ? t.rolledPercent : t.percentComplete)} %</span>
            </div>
          </Row>
          {status && <p className="text-[11px] text-muted pl-[120px]">Changer le statut ne modifie jamais les dates.</p>}
        </section>

        <section className="space-y-1">
          <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted">Planification</h3>
          <Row label="Mode">
            <select className="input" disabled={!canPlan || t.isSummary} value={t.mode} onChange={(e) => update({ mode: e.target.value as TaskDTO["mode"] })}>
              {Object.entries(MODE_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </Row>
          {!t.isSummary && (
            <>
              <Row label="Type">
                <div className="flex gap-2 items-center">
                  <select className="input" disabled={!canPlan} value={t.type} onChange={(e) => update({ type: e.target.value as TaskDTO["type"] })}>
                    {Object.entries(TYPE_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                  <label className="flex items-center gap-1 text-[11.5px] whitespace-nowrap" title="Pilotée par l'effort">
                    <input
                      type="checkbox"
                      disabled={!canPlan || t.type === "FIXED_WORK"}
                      checked={t.effortDriven}
                      onChange={(e) => update({ effortDriven: e.target.checked })}
                    />
                    Effort
                  </label>
                </div>
              </Row>
              <Row label="Durée">
                <CommitInput
                  disabled={!canPlan}
                  value={t.durationEstimated && t.durationMin === 480 && !t.start ? "" : formatDays(t.durationMin)}
                  placeholder="ex. 5j, 3h, 2sem"
                  onCommit={(v) => {
                    const m = parseDurationInput(snap, v);
                    if (m === null) return toast.error("Durée invalide");
                    dispatch([{ op: "task.work", id: t.id, field: "duration", value: m }]);
                  }}
                />
              </Row>
              <Row label="Travail">
                <CommitInput
                  disabled={!canPlan}
                  value={formatHours(t.computedWorkMin)}
                  placeholder="ex. 80h"
                  onCommit={(v) => {
                    const m = parseWorkInput(v);
                    if (m === null) return toast.error("Travail invalide");
                    dispatch([{ op: "task.work", id: t.id, field: "work", value: m }]);
                  }}
                />
              </Row>
            </>
          )}
          <Row label="Début">
            {t.mode === "MANUAL" ? (
              <input type="date" className="input" value={dateInput(t.manualStart ?? t.start)} onChange={(e) => setDate("manualStart", e.target.value)} />
            ) : (
              <span className="tabular">{formatWall(t.start, true, locale) || "—"}</span>
            )}
          </Row>
          <Row label="Fin">
            {t.mode === "MANUAL" ? (
              <input type="date" className="input" value={dateInput(t.manualFinish ?? t.finish)} onChange={(e) => setDate("manualFinish", e.target.value, "17:00")} />
            ) : (
              <span className="tabular">{formatWall(t.finish, true, locale) || "—"}</span>
            )}
          </Row>
          {t.isSummary && (
            <Row label="Durée">
              <span className="tabular">{formatDays(t.computedDurationMin)}</span>
            </Row>
          )}
          {!t.isSummary && (
            <>
              <Row label="Contrainte">
                <select className="input" disabled={!canPlan} value={t.constraintType} onChange={(e) => update({ constraintType: e.target.value as TaskDTO["constraintType"] })}>
                  {Object.entries(CONSTRAINT_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </Row>
              {!["ASAP", "ALAP"].includes(t.constraintType) && (
                <Row label="Date contrainte">
                  <input
                    type="date"
                    className="input"
                    disabled={!canPlan}
                    value={dateInput(t.constraintDate)}
                    onChange={(e) => setDate("constraintDate", e.target.value, t.constraintType.startsWith("F") || t.constraintType === "MFO" ? "17:00" : "08:00")}
                  />
                </Row>
              )}
            </>
          )}
          {!t.isSummary && (
            <Row label="Calendrier">
              <select className="input" disabled={!canPlan} value={t.calendarId ?? ""} onChange={(e) => update({ calendarId: e.target.value || null })}>
                <option value="">Calendrier du projet</option>
                {snap.calendars.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Row>
          )}
          <Row label="Échéance">
            <input type="date" className="input" disabled={!canPlan} value={dateInput(t.deadline)} onChange={(e) => setDate("deadline", e.target.value, "17:00")} />
          </Row>
          <Row label="Prédécesseurs">
            <CommitInput
              disabled={!canPlan}
              value={predecessorText(snap, t.id, locale)}
              placeholder="ex. 12FS+3j;15SS"
              onCommit={(v) => {
                try {
                  const ops = predecessorOps(snap, t.id, v);
                  if (ops.length) dispatch(ops, { label: "Prédécesseurs" });
                } catch (e) {
                  toast.error((e as Error).message);
                }
              }}
            />
          </Row>
          <Row label="Successeurs">
            <span className="tabular text-fg-2">{successorText(snap, t.id, locale) || "—"}</span>
          </Row>
          <Row label="Marges">
            <span className="tabular text-fg-2">
              totale {t.totalSlackMin === null ? "—" : formatDays(t.totalSlackMin)} · libre {t.freeSlackMin === null ? "—" : formatDays(t.freeSlackMin)}
            </span>
          </Row>
        </section>

        {!t.isSummary && (
          <section className="space-y-1.5">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted">Ressources</h3>
            {assignments.length === 0 && <p className="text-muted text-[12px]">Aucune ressource affectée.</p>}
            {assignments.map((a) => {
              const r = snap.resources.find((x) => x.id === a.resourceId);
              return (
                <div key={a.id} className="flex items-center gap-2">
                  <span className="size-5 rounded-full grid place-items-center text-[9px] font-semibold text-white shrink-0" style={{ background: r?.color }}>
                    {r?.initials}
                  </span>
                  <span className="flex-1 truncate">{r?.name}</span>
                  <span className="text-muted tabular text-[11.5px]">{formatHours(a.workMin)}</span>
                  <CommitInput
                    disabled={!canPlan}
                    className="w-16 h-7 text-right"
                    value={`${Math.round(a.units * 100)}`}
                    onCommit={(v) => {
                      const u = Number(v.replace("%", "").replace(",", ".")) / 100;
                      if (!(u > 0)) return toast.error("Unités invalides");
                      dispatch([{ op: "assign.set", taskId: t.id, resourceId: a.resourceId, units: u }]);
                    }}
                  />
                  <span className="text-muted">%</span>
                  {canPlan && (
                    <button className="btn-icon" title="Retirer" onClick={() => dispatch([{ op: "assign.remove", taskId: t.id, resourceId: a.resourceId }])}>
                      <Trash2 className="size-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
            {canPlan && (
              <div className="flex gap-2">
                <select className="input" value={newRes} onChange={(e) => setNewRes(e.target.value)}>
                  <option value="">Affecter une ressource…</option>
                  {snap.resources
                    .filter((r) => r.active && !assignments.some((a) => a.resourceId === r.id))
                    .map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name} — {r.jobTitle}
                      </option>
                    ))}
                </select>
                <button
                  className="btn-outline"
                  disabled={!newRes}
                  onClick={() => {
                    dispatch([{ op: "assign.set", taskId: t.id, resourceId: newRes, units: 1 }], { label: "Affecter" });
                    setNewRes("");
                  }}
                >
                  <Plus className="size-3.5" />
                </button>
              </div>
            )}
          </section>
        )}

        <section className="space-y-1">
          <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted">Suivi</h3>
          <Row label="Début réel">
            <input type="date" className="input" value={dateInput(t.actualStart)} onChange={(e) => setDate("actualStart", e.target.value)} />
          </Row>
          <Row label="Fin réelle">
            <input type="date" className="input" value={dateInput(t.actualFinish)} onChange={(e) => setDate("actualFinish", e.target.value, "17:00")} />
          </Row>
          <Row label="Travail restant">
            <span className="tabular text-fg-2">{formatHours(t.remainingWorkMin)}</span>
          </Row>
          {t.cost > 0 && (
            <Row label="Coût prévu">
              <span className="tabular text-fg-2">{formatMoney(t.cost, snap.project.currency)}</span>
            </Row>
          )}
          <Row label="Priorité">
            <CommitInput
              disabled={!canPlan}
              value={String(t.priority)}
              onCommit={(v) => {
                const n = Math.round(Number(v));
                if (Number.isFinite(n) && n >= 0 && n <= 1000) update({ priority: n });
                else toast.error("Priorité entre 0 et 1000");
              }}
            />
          </Row>
          <Row label="Étiquettes">
            <div className="flex flex-wrap gap-1">
              {snap.labels.map((l) => {
                const on = snap.taskLabels.some((x) => x.taskId === t.id && x.labelId === l.id);
                return (
                  <button
                    key={l.id}
                    disabled={!canPlan}
                    className={cn("chip border", on ? "text-white border-transparent" : "border-line text-fg-2")}
                    style={on ? { background: l.color } : undefined}
                    onClick={() => {
                      const cur = snap.taskLabels.filter((x) => x.taskId === t.id).map((x) => x.labelId);
                      dispatch([{ op: "label.set", taskId: t.id, labelIds: on ? cur.filter((x) => x !== l.id) : [...cur, l.id] }]);
                    }}
                  >
                    {l.name}
                  </button>
                );
              })}
            </div>
          </Row>
        </section>

        <Checklist taskId={t.id} />

        <section className="space-y-1.5">
          <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted">Notes, risques et blocages</h3>
          <NotesArea value={t.notes} placeholder="Description, notes de suivi…" onCommit={(notes) => update({ notes })} />
          <NotesArea value={t.blockers} placeholder="Blocages, risques identifiés…" onCommit={(blockers) => update({ blockers })} />
        </section>

        <TaskComments taskId={t.id} />
        </>
        )}
      </div>
    </aside>
  );
}

function NotesArea({ value, onCommit, placeholder }: { value: string; onCommit: (v: string) => void; placeholder: string }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return (
    <textarea
      className="input h-auto min-h-[64px] py-1.5 resize-y"
      value={v}
      placeholder={placeholder}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => v !== value && onCommit(v)}
    />
  );
}

/**
 * Panneau simplifié : nom, statut, avancement, durée, dates, responsables, « commence après », échéance, notes.
 * Les règles avancées (type de tâche, effort, contraintes…) gardent leurs valeurs par défaut.
 */
function SimpleTaskBody({ task: t }: { task: TaskDTO }) {
  const { locale } = useUI();
  const snap = useProject((s) => s.snap)!;
  const dispatch = useProject((s) => s.dispatch);
  const canPlan = useProject((s) => s.caps.includes("plan"));
  const [newRes, setNewRes] = useState("");
  const [newPred, setNewPred] = useState("");
  const update = (patch: Partial<TaskFields>) => dispatch([{ op: "task.update", id: t.id, patch }]);
  const assignments = snap.assignments.filter((a) => a.taskId === t.id);
  const preds = snap.dependencies.filter((d) => d.successorId === t.id);
  const pct = Math.round(t.isSummary ? t.rolledPercent : t.percentComplete);
  const days = Math.round(((t.isSummary ? t.computedDurationMin : t.durationMin) / 480) * 100) / 100;
  // Une tâche ne peut pas dépendre d'elle-même ni de ses propres ancêtres / descendants.
  const related = new Set<string>([t.id]);
  for (let p = t.parentId; p; p = snap.tasks.find((x) => x.id === p)?.parentId ?? null) related.add(p);
  const desc = (id: string) => snap.tasks.filter((x) => x.parentId === id).forEach((c) => (related.add(c.id), desc(c.id)));
  desc(t.id);

  return (
    <div className="space-y-4">
      <CommitInput value={t.name} onCommit={(name) => update({ name })} className="h-9 text-[14px] font-medium" placeholder="Nom de la tâche" />

      <section className="space-y-1">
        <Row label="Statut">
          <div className="flex flex-wrap gap-1">
            {snap.statuses
              .filter((s) => s.category !== "CANCELLED")
              .map((s) => (
                <button
                  key={s.id}
                  className={cn("chip border h-6 px-2", t.statusId === s.id ? "text-white border-transparent" : "border-line text-fg-2 hover:bg-surface-2")}
                  style={t.statusId === s.id ? { background: s.color } : undefined}
                  onClick={() => update({ statusId: t.statusId === s.id ? null : s.id, ...(s.category === "DONE" ? { percentComplete: 100 } : {}) })}
                  disabled={t.isSummary}
                >
                  {s.name}
                </button>
              ))}
          </div>
        </Row>
        <Row label="Avancement">
          <div className="flex items-center gap-2">
            <input
              type="range"
              min={0}
              max={100}
              step={10}
              value={pct}
              disabled={t.isSummary}
              onChange={(e) => update({ percentComplete: Number(e.target.value) })}
              className="flex-1 accent-[var(--brand)]"
            />
            <span className="tabular w-10 text-right">{pct} %</span>
          </div>
        </Row>
      </section>

      <section className="space-y-1">
        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted">Planning</h3>
        {!t.isSummary && (
          <Row label="Type">
            <div className="flex gap-1">
              <button className={cn("chip border h-6 px-2", !t.isMilestone ? "bg-brand-soft text-brand border-transparent" : "border-line text-fg-2")} disabled={!canPlan} onClick={() => t.isMilestone && dispatch([{ op: "task.work", id: t.id, field: "duration", value: 480 }])}>
                Tâche
              </button>
              <button className={cn("chip border h-6 px-2", t.isMilestone ? "bg-brand-soft text-brand border-transparent" : "border-line text-fg-2")} disabled={!canPlan} onClick={() => !t.isMilestone && update({ isMilestone: true })}>
                Jalon
              </button>
            </div>
          </Row>
        )}
        {!t.isSummary && !t.isMilestone && (
          <Row label="Durée (jours)">
            <CommitInput
              disabled={!canPlan}
              type="number"
              className="w-24"
              value={String(days)}
              onCommit={(v) => {
                const n = Number(v.replace(",", "."));
                if (!Number.isFinite(n) || n < 0) return toast.error("Durée invalide");
                dispatch([{ op: "task.work", id: t.id, field: "duration", value: Math.round(n * 480) }]);
              }}
            />
          </Row>
        )}
        <Row label="Début">
          {t.isSummary ? (
            <span className="tabular">{formatWall(t.start, false, locale) || "—"}</span>
          ) : (
            <input
              type="date"
              className="input w-40"
              disabled={!canPlan}
              value={t.start?.slice(0, 10) ?? ""}
              onChange={(e) => e.target.value && update({ constraintType: "SNET", constraintDate: `${e.target.value}T08:00` })}
              title="La tâche ne commencera pas avant cette date (elle peut commencer plus tard si elle attend une autre tâche)"
            />
          )}
        </Row>
        <Row label="Fin">
          <span className="tabular">{formatWall(t.finish, false, locale) || "—"}</span>
          {t.isSummary && <span className="text-muted text-[11.5px]"> · {days} j</span>}
        </Row>
        {!t.isSummary && (
          <Row label="Dépend de">
            <div className="space-y-1">
              {preds.map((d) => {
                const p = snap.tasks.find((x) => x.id === d.predecessorId);
                return (
                  <div key={d.id} className="rounded-md border border-line px-2 py-1.5 space-y-1.5">
                    <div className="flex items-center gap-1.5">
                      <span className="flex-1 truncate font-medium" title={p?.name}>
                        {p?.name}
                      </span>
                      {canPlan && (
                        <button className="btn-icon h-6 w-6" title="Retirer le lien" onClick={() => dispatch([{ op: "dep.delete", id: d.id }], { label: "Supprimer le lien" })}>
                          <X className="size-3.5" />
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 text-[12px]">
                      <select
                        className="input h-7 w-[120px]"
                        disabled={!canPlan}
                        value={d.type}
                        title="Type de lien"
                        onChange={(e) => dispatch([{ op: "dep.update", id: d.id, patch: { type: e.target.value as typeof d.type } }], { label: "Modifier le lien" })}
                      >
                        <option value="FS">Fin → Début</option>
                        <option value="SS">Début → Début</option>
                        <option value="FF">Fin → Fin</option>
                        <option value="SF">Début → Fin</option>
                      </select>
                      <span className="text-muted">+</span>
                      <input
                        key={`${d.id}-${d.lagMin}`}
                        type="number"
                        step={0.5}
                        className="input h-7 w-16 tabular"
                        disabled={!canPlan}
                        title="Décalage en jours ouvrés (négatif = chevauchement)"
                        defaultValue={d.lagMin / 480}
                        onBlur={(e) => {
                          const v = Number(e.target.value);
                          if (Number.isFinite(v) && Math.round(v * 480) !== d.lagMin) dispatch([{ op: "dep.update", id: d.id, patch: { lagMin: Math.round(v * 480) } }], { label: "Décalage" });
                        }}
                        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                      />
                      <span className="text-muted">j</span>
                    </div>
                    <p className="text-[11.5px] text-muted leading-snug">{describeDep(d.type, d.lagMin, p?.name ?? "?", t.name)}</p>
                  </div>
                );
              })}
              {canPlan && (
                <select
                  className="input"
                  value={newPred}
                  onChange={(e) => {
                    const v = e.target.value;
                    setNewPred("");
                    if (v) dispatch([{ op: "dep.create", dep: { id: crypto.randomUUID(), predecessorId: v, successorId: t.id, type: "FS", lagMin: 0 } }], { label: "Lier" });
                  }}
                >
                  <option value="">{preds.length ? "Ajouter une autre tâche…" : "Choisir la tâche à terminer avant…"}</option>
                  {snap.tasks
                    .filter((x) => !related.has(x.id) && !preds.some((d) => d.predecessorId === x.id))
                    .map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.wbs} {x.name}
                      </option>
                    ))}
                </select>
              )}
            </div>
          </Row>
        )}
        <Row label="Échéance">
          <input type="date" className="input w-40" disabled={!canPlan} value={t.deadline?.slice(0, 10) ?? ""} onChange={(e) => update({ deadline: e.target.value ? `${e.target.value}T17:00` : null })} />
        </Row>
        {t.deadline && t.finish && t.finish > t.deadline && <p className="text-[11.5px] text-danger pl-[120px]">La fin prévue dépasse l'échéance.</p>}
      </section>

      {!t.isSummary && (
        <section className="space-y-1.5">
          <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted">Responsables</h3>
          {assignments.map((a) => {
            const r = snap.resources.find((x) => x.id === a.resourceId);
            return (
              <div key={a.id} className="flex items-center gap-2">
                <span className="size-5 rounded-full grid place-items-center text-[9px] font-semibold text-white shrink-0" style={{ background: r?.color }}>
                  {r?.initials}
                </span>
                <span className="flex-1 truncate">{r?.name}</span>
                {canPlan && (
                  <button className="btn-icon h-6 w-6" title="Retirer" onClick={() => dispatch([{ op: "assign.remove", taskId: t.id, resourceId: a.resourceId }])}>
                    <X className="size-3.5" />
                  </button>
                )}
              </div>
            );
          })}
          {canPlan && (
            <select
              className="input"
              value={newRes}
              onChange={(e) => {
                const v = e.target.value;
                setNewRes("");
                if (v) dispatch([{ op: "assign.set", taskId: t.id, resourceId: v, units: 1 }], { label: "Affecter" });
              }}
            >
              <option value="">{assignments.length ? "Ajouter une personne…" : "Choisir un responsable…"}</option>
              {snap.resources
                .filter((r) => r.active && !assignments.some((a) => a.resourceId === r.id))
                .map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                    {r.jobTitle ? ` — ${r.jobTitle}` : ""}
                  </option>
                ))}
            </select>
          )}
        </section>
      )}

      <Checklist taskId={t.id} />

      <section className="space-y-1.5">
        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted">Notes</h3>
        <NotesArea value={t.notes} placeholder="Description, remarques, points bloquants…" onCommit={(notes) => update({ notes })} />
      </section>

      <TaskComments taskId={t.id} />
    </div>
  );
}
