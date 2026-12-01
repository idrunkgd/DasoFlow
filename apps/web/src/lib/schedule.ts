/**
 * Pont entre l'instantané projet et le moteur de planification. Exécuté côté client
 * (recalcul instantané après chaque modification) et côté serveur (valeurs de référence).
 */
import {
  formatLocal,
  parseLocal,
  schedule,
  type CalendarDef,
  type EngineTask,
  type ScheduleResult,
} from "@dasoflow/engine";
import type { ProjectSnapshot, TaskDTO, WallDate } from "./model";

export const toMin = (d: WallDate | null | undefined): number | null => (d ? parseLocal(d.slice(0, 16)) : null);
export const toWall = (m: number | null | undefined): WallDate | null => (m === null || m === undefined ? null : formatLocal(m));

export function toEngineTask(t: TaskDTO): EngineTask {
  return {
    id: t.id,
    num: t.num,
    parentId: t.parentId,
    order: t.order,
    name: t.name,
    mode: t.mode,
    type: t.type,
    effortDriven: t.effortDriven,
    isMilestone: t.isMilestone,
    durationMin: t.durationMin,
    workMin: t.workMin,
    constraintType: t.constraintType,
    constraintDate: toMin(t.constraintDate),
    deadline: toMin(t.deadline),
    calendarId: t.calendarId,
    manualStart: toMin(t.manualStart),
    manualFinish: toMin(t.manualFinish),
    actualStart: toMin(t.actualStart),
    actualFinish: toMin(t.actualFinish),
    percentComplete: t.percentComplete,
    fixedCost: t.fixedCost,
  };
}

export function toCalendarDefs(snap: ProjectSnapshot): CalendarDef[] {
  return snap.calendars.map((c) => ({
    id: c.id,
    name: c.name,
    week: c.week,
    baseId: c.baseId,
    exceptions: c.exceptions.map((e) => ({ start: e.start, end: e.end, working: e.working, intervals: e.intervals ?? undefined, name: e.name })),
    minutesPerDay: c.minutesPerDay,
    minutesPerWeek: c.minutesPerWeek,
    daysPerMonth: c.daysPerMonth,
  }));
}

export function runSchedule(snap: ProjectSnapshot): ScheduleResult {
  return schedule({
    projectStart: toMin(snap.project.startDate)!,
    projectCalendarId: snap.project.calendarId,
    calendars: toCalendarDefs(snap),
    tasks: snap.tasks.map(toEngineTask),
    dependencies: snap.dependencies,
    resources: snap.resources.map((r) => ({ id: r.id, calendarId: r.calendarId, maxUnits: r.maxUnits, costPerHour: r.costPerHour ?? undefined })),
    assignments: snap.assignments.map((a) => ({ ...a })),
  });
}

/** Recalcule le planning et écrit les champs calculés dans un nouvel instantané (tri hiérarchique). */
export function recompute(snap: ProjectSnapshot): ProjectSnapshot {
  const r = runSchedule(snap);
  const byId = new Map(snap.tasks.map((t) => [t.id, t]));
  const tasks: TaskDTO[] = [];
  for (const id of r.outline) {
    const t = byId.get(id)!;
    const c = r.tasks.get(id)!;
    tasks.push({
      ...t,
      wbs: c.wbs,
      outlineLevel: c.outlineLevel,
      isSummary: c.isSummary,
      start: toWall(c.start),
      finish: toWall(c.finish),
      lateStart: toWall(c.lateStart),
      lateFinish: toWall(c.lateFinish),
      totalSlackMin: c.totalSlackMin,
      freeSlackMin: c.freeSlackMin,
      critical: c.critical,
      nearCritical: c.nearCritical,
      computedDurationMin: c.durationMin,
      computedWorkMin: c.workMin,
      remainingWorkMin: c.remainingWorkMin,
      cost: Math.round(c.cost * 100) / 100,
      rolledPercent: c.percentComplete,
      conflicts: c.conflicts.map((x) => x.message),
    });
  }
  return {
    ...snap,
    tasks,
    scheduleConflicts: r.conflicts.map((c) => ({ code: c.code, taskId: c.taskId, message: c.message })),
    projectFinish: toWall(r.projectFinish),
  };
}
