"use client";

import { buildCalendars, parseLocal } from "@dasoflow/engine";
import { ChevronLeft, ChevronRight, Diamond } from "lucide-react";
import { useMemo, useState } from "react";
import { useProject } from "@/lib/client/store";
import { toCalendarDefs } from "@/lib/schedule";
import { cn } from "@/lib/utils";

const DAY = 86_400_000;
const WD = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];
const MONTHS = ["Janvier", "Février", "Mars", "Avril", "Mai", "Juin", "Juillet", "Août", "Septembre", "Octobre", "Novembre", "Décembre"];

/** Calendrier mensuel : tâches feuilles et jalons sur leurs jours, jours chômés grisés. */
export function CalendarView() {
  const snap = useProject((s) => s.snap)!;
  const openTask = useProject((s) => s.openTask);
  const [cursor, setCursor] = useState(() => {
    const n = new Date();
    return { y: n.getFullYear(), m: n.getMonth() };
  });
  const cal = useMemo(() => buildCalendars(toCalendarDefs(snap)).get(snap.project.calendarId)!, [snap]);

  const weeks = useMemo(() => {
    const first = Date.UTC(cursor.y, cursor.m, 1) / DAY;
    const startDay = first - ((new Date(first * DAY).getUTCDay() + 6) % 7);
    const last = Date.UTC(cursor.y, cursor.m + 1, 0) / DAY;
    const out: number[][] = [];
    for (let d = startDay; d <= last; d += 7) out.push(Array.from({ length: 7 }, (_, i) => d + i));
    return out;
  }, [cursor]);

  const items = useMemo(
    () =>
      snap.tasks
        .filter((t) => !t.isSummary && t.start && t.finish)
        .map((t) => ({ t, s: Math.floor(parseLocal(t.start!) / 1440), f: Math.floor((parseLocal(t.finish!) - 1) / 1440) }))
        .map((x) => ({ ...x, f: Math.max(x.s, x.f) })),
    [snap.tasks],
  );
  const today = Math.floor(Date.now() / DAY);

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="view-toolbar shrink-0 flex items-center gap-1 px-3 border-b border-line bg-surface">
        <button className="btn-icon" onClick={() => setCursor((c) => (c.m === 0 ? { y: c.y - 1, m: 11 } : { y: c.y, m: c.m - 1 }))} aria-label="Mois précédent">
          <ChevronLeft className="size-4" />
        </button>
        <button className="btn-icon" onClick={() => setCursor((c) => (c.m === 11 ? { y: c.y + 1, m: 0 } : { y: c.y, m: c.m + 1 }))} aria-label="Mois suivant">
          <ChevronRight className="size-4" />
        </button>
        <button className="btn-ghost" onClick={() => setCursor({ y: new Date().getFullYear(), m: new Date().getMonth() })}>
          Aujourd'hui
        </button>
        <h2 className="font-semibold ml-2">
          {MONTHS[cursor.m]} {cursor.y}
        </h2>
      </div>
      <div className="grid grid-cols-7 border-b border-line bg-surface text-[11px] text-muted font-semibold">
        {WD.map((d) => (
          <div key={d} className="px-2 h-7 flex items-center border-r border-line">
            {d}
          </div>
        ))}
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto scroll-thin bg-surface">
        {weeks.map((w) => {
          const ws = w[0]!;
          const we = w[6]!;
          const inWeek = items.filter((x) => x.s <= we && x.f >= ws).sort((a, b) => a.s - b.s || b.f - a.f);
          // Empilement en couloirs pour éviter les chevauchements.
          const lanes: number[] = [];
          const placed = inWeek.map((x) => {
            const s = Math.max(x.s, ws);
            let lane = lanes.findIndex((end) => end < s);
            if (lane < 0) lane = lanes.length;
            lanes[lane] = Math.min(x.f, we);
            return { ...x, lane, s, e: Math.min(x.f, we) };
          });
          const shown = placed.filter((p) => p.lane < 6);
          return (
            <div key={ws} className="relative grid grid-cols-7 border-b border-line" style={{ minHeight: 40 + Math.min(lanes.length, 6) * 20 }}>
              {w.map((d) => {
                const dt = new Date(d * DAY);
                return (
                  <div key={d} className={cn("border-r border-line px-1.5 pt-1 text-[11px]", !cal.isWorkingDay(d) && "bg-[var(--nonworking)]", dt.getUTCMonth() !== cursor.m && "text-muted/60")}>
                    <span className={cn("tabular", d === today && "inline-grid place-items-center size-5 rounded-full bg-brand text-white font-semibold")}>{dt.getUTCDate()}</span>
                  </div>
                );
              })}
              {shown.map((p) => (
                <button
                  key={p.t.id}
                  onClick={() => openTask(p.t.id)}
                  title={`${p.t.wbs} ${p.t.name}`}
                  className={cn(
                    "absolute h-[18px] rounded px-1.5 text-[11px] font-medium text-white truncate text-left flex items-center gap-1",
                    p.t.critical ? "bg-[var(--bar-critical)]" : "bg-[var(--bar)]",
                    p.t.isMilestone && "bg-[var(--bar-summary)] text-[var(--surface)]",
                  )}
                  style={{ left: `calc(${((p.s - ws) / 7) * 100}% + 2px)`, width: `calc(${((p.e - p.s + 1) / 7) * 100}% - 4px)`, top: 24 + p.lane * 20 }}
                >
                  {p.t.isMilestone && <Diamond className="size-2.5 shrink-0" fill="currentColor" />}
                  <span className="truncate">{p.t.name}</span>
                </button>
              ))}
              {placed.length > shown.length && <span className="absolute right-1 bottom-0.5 text-[10px] text-muted">+{placed.length - shown.length}</span>}
            </div>
          );
        })}
      </div>
    </div>
  );
}
