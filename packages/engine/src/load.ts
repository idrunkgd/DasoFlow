import { buildCalendars } from "./calendar";
import { MINUTES_PER_DAY_CLOCK, dayIndex } from "./time";
import type { CalendarDef } from "./calendar";
import type { EngineAssignment, EngineResource, ScheduleResult } from "./types";

export interface DailyLoad {
  day: number;
  /** Travail planifié (minutes). */
  workMin: number;
  /** Capacité disponible (minutes) = temps ouvré × capacité maximale. */
  capacityMin: number;
  /** Détail par tâche. */
  byTask: Record<string, number>;
}

export interface ResourceLoad {
  resourceId: string;
  days: DailyLoad[];
  totalWorkMin: number;
  overallocatedDays: number[];
}

/**
 * Charge quotidienne des ressources : chaque affectation répartit son travail uniformément
 * sur le temps ouvré de la ressource entre le début et la fin de la tâche (profil plat).
 */
export function computeResourceLoad(args: {
  schedule: ScheduleResult;
  calendars: CalendarDef[];
  projectCalendarId: string;
  resources: EngineResource[];
  assignments: EngineAssignment[];
  fromDay: number;
  toDay: number;
}): ResourceLoad[] {
  const cals = buildCalendars(args.calendars);
  const projectCal = cals.get(args.projectCalendarId)!;
  const out: ResourceLoad[] = [];
  for (const r of args.resources) {
    const cal = (r.calendarId ? cals.get(r.calendarId) : undefined) ?? projectCal;
    const days = new Map<number, DailyLoad>();
    for (let d = args.fromDay; d <= args.toDay; d++) {
      days.set(d, { day: d, workMin: 0, capacityMin: cal.dayWorkingMinutes(d) * r.maxUnits, byTask: {} });
    }
    let total = 0;
    for (const a of args.assignments) {
      if (a.resourceId !== r.id || a.workMin <= 0) continue;
      const t = args.schedule.tasks.get(a.taskId);
      if (!t || t.start === null || t.finish === null || t.isSummary) continue;
      const span = cal.workingBetween(t.start, t.finish);
      if (span <= 0) continue;
      const rate = a.workMin / span;
      total += a.workMin;
      for (let d = Math.max(dayIndex(t.start), args.fromDay); d <= Math.min(dayIndex(t.finish), args.toDay); d++) {
        const lo = Math.max(t.start, d * MINUTES_PER_DAY_CLOCK);
        const hi = Math.min(t.finish, (d + 1) * MINUTES_PER_DAY_CLOCK);
        const wm = cal.workingBetween(lo, hi) * rate;
        if (wm <= 0) continue;
        const dl = days.get(d)!;
        dl.workMin += wm;
        dl.byTask[a.taskId] = (dl.byTask[a.taskId] ?? 0) + wm;
      }
    }
    const list = [...days.values()].map((d) => ({ ...d, workMin: Math.round(d.workMin) }));
    out.push({
      resourceId: r.id,
      days: list,
      totalWorkMin: Math.round(total),
      overallocatedDays: list.filter((d) => d.workMin > d.capacityMin + 0.5).map((d) => d.day),
    });
  }
  return out;
}
