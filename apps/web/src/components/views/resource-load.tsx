"use client";

import { computeResourceLoad, parseLocal } from "@dasoflow/engine";
import { AlertTriangle } from "lucide-react";
import { useMemo, useState } from "react";
import { useProject } from "@/lib/client/store";
import { runSchedule, toCalendarDefs } from "@/lib/schedule";
import { cn, formatHours } from "@/lib/utils";

type Bucket = "day" | "week" | "month";

/** Charge des ressources sur le projet : heatmap par période, surallocations mises en évidence. */
export function ResourceLoad() {
  const snap = useProject((s) => s.snap)!;
  const openTask = useProject((s) => s.openTask);
  const [bucket, setBucket] = useState<Bucket>("week");
  const [selected, setSelected] = useState<string | null>(null);

  const data = useMemo(() => {
    const sched = runSchedule(snap);
    let lo = Infinity;
    let hi = -Infinity;
    for (const t of snap.tasks) {
      if (t.start) lo = Math.min(lo, parseLocal(t.start));
      if (t.finish) hi = Math.max(hi, parseLocal(t.finish));
    }
    if (lo === Infinity) return null;
    const fromDay = Math.floor(lo / 1440);
    const toDay = Math.ceil(hi / 1440);
    const used = new Set(snap.assignments.map((a) => a.resourceId));
    const resources = snap.resources.filter((r) => used.has(r.id));
    const loads = computeResourceLoad({
      schedule: sched,
      calendars: toCalendarDefs(snap),
      projectCalendarId: snap.project.calendarId,
      resources: resources.map((r) => ({ id: r.id, calendarId: r.calendarId, maxUnits: r.maxUnits })),
      assignments: snap.assignments,
      fromDay,
      toDay,
    });
    const keyOf = (d: number) => {
      const dt = new Date(d * 86_400_000);
      if (bucket === "day") return d;
      if (bucket === "month") return dt.getUTCFullYear() * 12 + dt.getUTCMonth();
      return d - ((dt.getUTCDay() + 6) % 7);
    };
    const labelOf = (k: number) => {
      if (bucket === "month") return `${String((k % 12) + 1).padStart(2, "0")}/${String(Math.floor(k / 12)).slice(2)}`;
      const dt = new Date(k * 86_400_000);
      return `${dt.getUTCDate()}/${dt.getUTCMonth() + 1}`;
    };
    const keys: number[] = [];
    for (let d = fromDay; d <= toDay; d++) {
      const k = keyOf(d);
      if (keys[keys.length - 1] !== k) keys.push(k);
    }
    const rows = loads.map((l) => {
      const cells = new Map<number, { work: number; cap: number; tasks: Record<string, number> }>();
      for (const d of l.days) {
        const k = keyOf(d.day);
        const c = cells.get(k) ?? { work: 0, cap: 0, tasks: {} };
        c.work += d.workMin;
        c.cap += d.capacityMin;
        for (const [tid, m] of Object.entries(d.byTask)) c.tasks[tid] = (c.tasks[tid] ?? 0) + m;
        cells.set(k, c);
      }
      return { resource: resources.find((r) => r.id === l.resourceId)!, total: l.totalWorkMin, over: l.overallocatedDays.length, cells };
    });
    return { keys, labelOf, rows };
  }, [snap, bucket]);

  if (!data) return <div className="flex-1 grid place-items-center text-muted">Aucune tâche planifiée.</div>;

  const color = (ratio: number) =>
    ratio === 0 ? "transparent" : ratio > 1.001 ? `color-mix(in srgb, var(--danger) ${Math.min(90, 40 + (ratio - 1) * 100)}%, transparent)` : `color-mix(in srgb, var(--brand) ${Math.round(12 + ratio * 60)}%, transparent)`;

  const sel = data.rows.find((r) => r.resource.id === selected);

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="view-toolbar shrink-0 flex items-center gap-2 px-3 border-b border-line bg-surface">
        <div className="flex items-center rounded-[var(--radius)] border border-line p-0.5 gap-0.5">
          {(["day", "week", "month"] as const).map((b) => (
            <button key={b} className={cn("btn h-[calc(var(--h-btn)-6px)] px-2.5", bucket === b ? "bg-brand-soft text-brand" : "text-fg-2 hover:bg-surface-2")} onClick={() => setBucket(b)}>
              {b === "day" ? "Jour" : b === "week" ? "Semaine" : "Mois"}
            </button>
          ))}
        </div>
        <span className="text-[11.5px] text-muted flex items-center gap-3 ml-2">
          <span className="flex items-center gap-1">
            <span className="size-3 rounded-sm" style={{ background: color(0.5) }} /> charge
          </span>
          <span className="flex items-center gap-1">
            <span className="size-3 rounded-sm" style={{ background: color(1.3) }} /> surallocation
          </span>
        </span>
      </div>
      <div className="flex-1 min-h-0 overflow-auto scroll-thin bg-surface">
        <table className="border-separate border-spacing-0 text-[11.5px]">
          <thead className="sticky top-0 z-10 bg-surface">
            <tr>
              <th className="sticky left-0 z-20 bg-surface text-left px-3 h-8 border-b border-r border-line min-w-[230px] font-semibold text-muted">Ressource</th>
              {data.keys.map((k) => (
                <th key={k} className="h-8 border-b border-line px-1 font-normal text-muted min-w-[46px] whitespace-nowrap">
                  {data.labelOf(k)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.rows.map((r) => (
              <tr key={r.resource.id} className={cn("cursor-pointer", selected === r.resource.id && "bg-[var(--selection)]")} onClick={() => setSelected(r.resource.id === selected ? null : r.resource.id)}>
                <td className="sticky left-0 bg-surface z-10 px-3 h-9 border-b border-r border-line">
                  <div className="flex items-center gap-2">
                    <span className="size-5 rounded-full grid place-items-center text-[8.5px] font-semibold text-white" style={{ background: r.resource.color }}>
                      {r.resource.initials}
                    </span>
                    <span className="font-medium truncate">{r.resource.name}</span>
                    <span className="ml-auto text-muted tabular">{formatHours(r.total)}</span>
                    {r.over > 0 && <AlertTriangle className="size-3.5 text-danger" aria-label={`${r.over} jour(s) en surallocation`} />}
                  </div>
                </td>
                {data.keys.map((k) => {
                  const c = r.cells.get(k);
                  const ratio = c && c.cap > 0 ? c.work / c.cap : c && c.work > 0 ? 2 : 0;
                  return (
                    <td key={k} className="border-b border-line/60 text-center tabular p-0" title={c ? `${formatHours(c.work)} / ${formatHours(c.cap)} disponibles` : undefined}>
                      <div className="h-9 grid place-items-center mx-px" style={{ background: color(ratio) }}>
                        {c && c.work > 0 ? Math.round((c.work / 60) * 10) / 10 : ""}
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        {data.rows.length === 0 && <p className="text-center text-muted py-16">Aucune ressource affectée sur ce projet.</p>}
      </div>
      {sel && (
        <div className="h-[180px] shrink-0 border-t border-line bg-surface overflow-y-auto scroll-thin p-3">
          <h3 className="font-semibold mb-2">Affectations de {sel.resource.name}</h3>
          <ul className="space-y-1">
            {snap.assignments
              .filter((a) => a.resourceId === sel.resource.id)
              .map((a) => {
                const t = snap.tasks.find((x) => x.id === a.taskId)!;
                return (
                  <li key={a.id}>
                    <button className="flex items-center gap-3 w-full text-left hover:bg-surface-2 rounded px-1.5 h-7" onClick={() => openTask(t.id)}>
                      <span className="font-mono text-[11px] text-muted w-12">{t.wbs}</span>
                      <span className="flex-1 truncate">{t.name}</span>
                      <span className="tabular text-muted">{Math.round(a.units * 100)} %</span>
                      <span className="tabular w-16 text-right">{formatHours(a.workMin)}</span>
                    </button>
                  </li>
                );
              })}
          </ul>
        </div>
      )}
    </div>
  );
}
