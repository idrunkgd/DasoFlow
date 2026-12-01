import { belgianCalendar } from "../src/holidays";
import { parseLocal, formatLocal } from "../src/time";
import type { EngineDependency, EngineTask, ScheduleInput } from "../src/types";
import { schedule } from "../src/scheduler";

export const D = 480; // 1 jour ouvré
export const CAL = belgianCalendar("be", 2025, 2028);

let seq = 0;
export function task(id: string, p: Partial<EngineTask> = {}): EngineTask {
  seq += 1;
  return {
    id,
    num: p.num ?? seq,
    parentId: null,
    order: seq,
    mode: "AUTO",
    type: "FIXED_UNITS",
    effortDriven: false,
    isMilestone: false,
    durationMin: D,
    constraintType: "ASAP",
    constraintDate: null,
    deadline: null,
    calendarId: null,
    manualStart: null,
    manualFinish: null,
    actualStart: null,
    actualFinish: null,
    percentComplete: 0,
    ...p,
  };
}

export function dep(pred: string, succ: string, type: EngineDependency["type"] = "FS", lagMin = 0): EngineDependency {
  return { id: `${pred}->${succ}`, predecessorId: pred, successorId: succ, type, lagMin };
}

export const at = parseLocal;
export const fmt = formatLocal;

export function run(tasks: EngineTask[], deps: EngineDependency[] = [], extra: Partial<ScheduleInput> = {}) {
  return schedule({
    projectStart: at("2026-03-02T08:00"), // lundi
    projectCalendarId: "be",
    calendars: [CAL],
    tasks,
    dependencies: deps,
    ...extra,
  });
}

export function dates(r: ReturnType<typeof run>, id: string) {
  const t = r.tasks.get(id)!;
  return [t.start === null ? null : fmt(t.start), t.finish === null ? null : fmt(t.finish)];
}
