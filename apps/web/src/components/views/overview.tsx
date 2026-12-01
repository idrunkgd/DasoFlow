"use client";

import { parseLocal } from "@dasoflow/engine";
import { AlertTriangle, Ban, CheckCircle2, Clock, Diamond, Flag, Route, Timer } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useUI } from "@/components/providers";
import { isLate } from "@/lib/client/fields";
import { useProject } from "@/lib/client/store";
import { cn, formatDays, formatHours, formatMoney, formatWall } from "@/lib/utils";

function Kpi({ icon: Icon, label, value, sub, tone }: { icon: typeof Clock; label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: "danger" | "warning" | "success" }) {
  return (
    <div className="panel p-3">
      <div className="flex items-center gap-1.5 text-[11.5px] text-muted">
        <Icon className={cn("size-3.5", tone === "danger" && "text-danger", tone === "warning" && "text-warning", tone === "success" && "text-success")} />
        {label}
      </div>
      <div className="mt-1 text-[22px] font-semibold tracking-tight tabular">{value}</div>
      {sub && <div className="text-[11.5px] text-muted mt-0.5">{sub}</div>}
    </div>
  );
}

/** Tableau de bord du projet : tous les indicateurs sont calculés à partir des données réelles. */
export function Overview() {
  const { locale, expert } = useUI();
  const snap = useProject((s) => s.snap)!;
  const openTask = useProject((s) => s.openTask);
  const [baseline, setBaseline] = useState<{ finish: string | null; work: number; cost: number; byTask: Map<string, string | null> } | null>(null);

  useEffect(() => {
    fetch(`/api/projects/${snap.project.id}/baselines?index=0`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { baselines: { index: number }[]; tasks: { taskId: string; finish: string | null; workMin: number; cost: number }[] } | null) => {
        if (!d?.baselines.some((b) => b.index === 0)) return;
        const roots = new Set(snap.tasks.filter((t) => !t.parentId).map((t) => t.id));
        const rootRows = d.tasks.filter((t) => roots.has(t.taskId));
        setBaseline({
          finish: d.tasks.reduce<string | null>((m, t) => (t.finish && (!m || t.finish > m) ? t.finish : m), null),
          work: rootRows.reduce((s, t) => s + t.workMin, 0),
          cost: rootRows.reduce((s, t) => s + t.cost, 0),
          byTask: new Map(d.tasks.map((t) => [t.taskId, t.finish])),
        });
      })
      .catch(() => undefined);
  }, [snap.project.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const k = useMemo(() => {
    const leaves = snap.tasks.filter((t) => !t.isSummary);
    const roots = snap.tasks.filter((t) => !t.parentId);
    const blockedIds = new Set(snap.statuses.filter((s) => s.category === "BLOCKED").map((s) => s.id));
    const totalDur = leaves.reduce((s, t) => s + t.durationMin, 0);
    const progress = totalDur ? leaves.reduce((s, t) => s + t.durationMin * t.percentComplete, 0) / totalDur : 0;
    const work = roots.reduce((s, t) => s + t.computedWorkMin, 0);
    const remaining = roots.reduce((s, t) => s + t.remainingWorkMin, 0);
    const cost = roots.reduce((s, t) => s + t.cost, 0);
    const milestones = leaves.filter((t) => t.isMilestone).sort((a, b) => (a.finish ?? "").localeCompare(b.finish ?? ""));
    const now = new Date();
    const nowIso = now.toISOString().slice(0, 16);
    // Avancement attendu à date : part de la durée planifiée écoulée.
    const expected = totalDur
      ? leaves.reduce((s, t) => {
          if (!t.start || !t.finish) return s;
          if (t.finish <= nowIso) return s + t.durationMin * 100;
          if (t.start >= nowIso) return s;
          const a = parseLocal(t.start);
          const b = parseLocal(t.finish);
          const n = parseLocal(nowIso);
          return s + t.durationMin * ((n - a) / Math.max(1, b - a)) * 100;
        }, 0) / totalDur
      : 0;
    return {
      leaves,
      progress,
      expected,
      done: leaves.filter((t) => t.percentComplete >= 100).length,
      late: leaves.filter((t) => isLate(t)),
      blocked: leaves.filter((t) => t.statusId && blockedIds.has(t.statusId)),
      critical: leaves.filter((t) => t.critical),
      milestones,
      work,
      remaining,
      cost,
      wbsRoots: roots,
    };
  }, [snap]);

  const finish = snap.projectFinish;
  const variance = baseline?.finish && finish ? Math.round((parseLocal(finish) - parseLocal(baseline.finish)) / 1440) : null;

  return (
    <div className="flex-1 overflow-auto scroll-thin">
      <div className="max-w-[1400px] mx-auto p-4 space-y-4">
        <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-6 gap-3">
          <Kpi icon={Timer} label="Avancement" value={`${Math.round(k.progress)} %`} sub={<>attendu à date : {Math.round(k.expected)} %</>} tone={k.progress + 5 < k.expected ? "warning" : "success"} />
          <Kpi
            icon={Flag}
            label="Fin prévisionnelle"
            value={formatWall(finish, false, locale)}
            sub={variance === null ? "aucune baseline" : variance === 0 ? "conforme à la baseline" : `${variance > 0 ? "+" : ""}${variance} j calendaires vs baseline`}
            tone={variance !== null && variance > 0 ? "danger" : undefined}
          />
          <Kpi icon={CheckCircle2} label="Tâches terminées" value={`${k.done} / ${k.leaves.length}`} tone="success" />
          <Kpi icon={AlertTriangle} label="En retard" value={k.late.length} tone={k.late.length ? "warning" : undefined} />
          <Kpi icon={Ban} label="Bloquées" value={k.blocked.length} tone={k.blocked.length ? "danger" : undefined} />
          {expert && <Kpi icon={Route} label="Tâches critiques" value={k.critical.length} sub={`${snap.scheduleConflicts.length} conflit(s) de planification`} tone={k.critical.length ? "danger" : undefined} />}
        </div>

        <div className="grid lg:grid-cols-3 gap-4">
          <section className="panel p-3 lg:col-span-2">
            <h2 className="font-semibold mb-3">Avancement par lot</h2>
            <div className="space-y-2">
              {k.wbsRoots.map((t) => (
                <button key={t.id} className="w-full grid grid-cols-[1fr_120px_200px_48px] items-center gap-3 text-left hover:bg-surface-2 rounded px-1.5 py-1" onClick={() => openTask(t.id)}>
                  <span className="truncate">
                    <span className="font-mono text-[11px] text-muted mr-2">{t.wbs}</span>
                    {t.name}
                    {t.critical && <span className="ml-2 size-1.5 inline-block rounded-full bg-[var(--bar-critical)]" />}
                  </span>
                  <span className="text-[11.5px] text-muted tabular">
                    {formatWall(t.start, false, locale)} → {formatWall(t.finish, false, locale)}
                  </span>
                  <span className="h-2 rounded-full bg-surface-3 overflow-hidden">
                    <span className="block h-full bg-brand" style={{ width: `${t.isSummary ? t.rolledPercent : t.percentComplete}%` }} />
                  </span>
                  <span className="tabular text-right text-[12px]">{Math.round(t.isSummary ? t.rolledPercent : t.percentComplete)} %</span>
                </button>
              ))}
            </div>
          </section>

          {expert && (
          <section className="panel p-3">
            <h2 className="font-semibold mb-3">Travail et coûts</h2>
            <dl className="grid grid-cols-2 gap-y-2 text-[12.5px]">
              <dt className="text-muted">Travail prévu</dt>
              <dd className="tabular text-right">{formatHours(k.work)}</dd>
              <dt className="text-muted">Travail réalisé</dt>
              <dd className="tabular text-right">{formatHours(k.work - k.remaining)}</dd>
              <dt className="text-muted">Travail restant</dt>
              <dd className="tabular text-right">{formatHours(k.remaining)}</dd>
              {baseline && (
                <>
                  <dt className="text-muted">Travail baseline</dt>
                  <dd className="tabular text-right">{formatHours(baseline.work)}</dd>
                </>
              )}
              <dt className="text-muted pt-2 border-t border-line">Coût prévu</dt>
              <dd className="tabular text-right pt-2 border-t border-line">{formatMoney(k.cost, snap.project.currency)}</dd>
              {snap.project.budget !== null && (
                <>
                  <dt className="text-muted">Budget</dt>
                  <dd className={cn("tabular text-right", k.cost > snap.project.budget && "text-danger")}>{formatMoney(snap.project.budget, snap.project.currency)}</dd>
                </>
              )}
              {baseline && (
                <>
                  <dt className="text-muted">Coût baseline</dt>
                  <dd className="tabular text-right">{formatMoney(baseline.cost, snap.project.currency)}</dd>
                </>
              )}
            </dl>
          </section>
          )}

          <section className="panel p-3">
            <h2 className="font-semibold mb-3">Jalons</h2>
            <ul className="space-y-1.5">
              {k.milestones.map((m) => {
                const bf = baseline?.byTask.get(m.id);
                const slip = bf && m.finish ? Math.round((parseLocal(m.finish) - parseLocal(bf)) / 1440) : 0;
                return (
                  <li key={m.id}>
                    <button className="w-full flex items-center gap-2 text-left hover:bg-surface-2 rounded px-1.5 h-7" onClick={() => openTask(m.id)}>
                      <Diamond className={cn("size-3", m.percentComplete >= 100 ? "text-success" : m.critical ? "text-danger" : "text-fg-2")} fill="currentColor" />
                      <span className="flex-1 truncate">{m.name}</span>
                      {slip > 0 && <span className="text-[11px] text-danger tabular">+{slip} j</span>}
                      <span className="tabular text-[11.5px] text-muted">{formatWall(m.finish, false, locale)}</span>
                    </button>
                  </li>
                );
              })}
              {k.milestones.length === 0 && <li className="text-muted text-[12px]">Aucun jalon.</li>}
            </ul>
          </section>

          {expert && (
          <section className="panel p-3">
            <h2 className="font-semibold mb-3">Chemin critique</h2>
            <ol className="space-y-1 max-h-[260px] overflow-y-auto scroll-thin">
              {k.critical
                .filter((t) => t.percentComplete < 100)
                .sort((a, b) => (a.start ?? "").localeCompare(b.start ?? ""))
                .map((t) => (
                  <li key={t.id}>
                    <button className="w-full flex items-center gap-2 text-left hover:bg-surface-2 rounded px-1.5 h-7" onClick={() => openTask(t.id)}>
                      <span className="font-mono text-[11px] text-muted w-10">{t.wbs}</span>
                      <span className="flex-1 truncate">{t.name}</span>
                      <span className="tabular text-[11.5px] text-muted">{formatDays(t.durationMin)}</span>
                    </button>
                  </li>
                ))}
            </ol>
          </section>
          )}

          <section className="panel p-3">
            <h2 className="font-semibold mb-3">En retard et bloquées</h2>
            <ul className="space-y-1 max-h-[260px] overflow-y-auto scroll-thin">
              {[...k.blocked, ...k.late.filter((t) => !k.blocked.includes(t))].map((t) => (
                <li key={t.id}>
                  <button className="w-full flex items-center gap-2 text-left hover:bg-surface-2 rounded px-1.5 h-7" onClick={() => openTask(t.id)}>
                    {k.blocked.includes(t) ? <Ban className="size-3.5 text-danger" /> : <AlertTriangle className="size-3.5 text-warning" />}
                    <span className="flex-1 truncate">{t.name}</span>
                    <span className="tabular text-[11.5px] text-muted">{formatWall(t.finish, false, locale)}</span>
                    <span className="tabular text-[11.5px] w-9 text-right">{Math.round(t.percentComplete)} %</span>
                  </button>
                </li>
              ))}
              {k.late.length + k.blocked.length === 0 && <li className="text-muted text-[12px]">Rien à signaler.</li>}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
