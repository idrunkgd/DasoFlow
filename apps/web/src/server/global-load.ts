import "server-only";
import { buildCalendars, computeResourceLoad } from "@dasoflow/engine";
import type { SessionUser } from "./auth";
import { loadSnapshot } from "./project-store";
import { listProjects } from "./queries";
import { runSchedule, toCalendarDefs } from "@/lib/schedule";

export interface GlobalLoadRow {
  resourceId: string;
  weeks: Record<number, { work: number; cap: number; byProject: Record<string, number> }>;
}

/** Charge hebdomadaire multiprojet de chaque ressource (projets actifs visibles par l'utilisateur). */
export async function globalLoad(user: SessionUser, weeks = 16) {
  const projects = (await listProjects(user)).filter((p) => p.status === "ACTIVE");
  const today = Math.floor(Date.now() / 86_400_000);
  const monday = today - ((new Date(today * 86_400_000).getUTCDay() + 6) % 7);
  const fromDay = monday;
  const toDay = monday + weeks * 7 - 1;
  const rows = new Map<string, GlobalLoadRow>();
  const names = new Map<string, string>();
  for (const p of projects.slice(0, 60)) {
    const snap = await loadSnapshot(p.id);
    names.set(p.id, p.code);
    if (!snap.assignments.length) continue;
    const used = new Set(snap.assignments.map((a) => a.resourceId));
    const res = snap.resources.filter((r) => used.has(r.id));
    const loads = computeResourceLoad({
      schedule: runSchedule(snap),
      calendars: toCalendarDefs(snap),
      projectCalendarId: snap.project.calendarId,
      resources: res.map((r) => ({ id: r.id, calendarId: r.calendarId, maxUnits: r.maxUnits })),
      assignments: snap.assignments,
      fromDay,
      toDay,
    });
    const cals = buildCalendars(toCalendarDefs(snap));
    for (const l of loads) {
      const known = rows.has(l.resourceId);
      const row = rows.get(l.resourceId) ?? { resourceId: l.resourceId, weeks: {} };
      if (!known) {
        // Capacité calculée une seule fois par ressource (calendrier de la ressource × capacité max).
        const r = res.find((x) => x.id === l.resourceId)!;
        const cal = (r.calendarId ? cals.get(r.calendarId) : undefined) ?? cals.get(snap.project.calendarId)!;
        for (let d = fromDay; d <= toDay; d++) {
          const w = fromDay + Math.floor((d - fromDay) / 7) * 7;
          (row.weeks[w] ??= { work: 0, cap: 0, byProject: {} }).cap += cal.dayWorkingMinutes(d) * r.maxUnits;
        }
      }
      for (const d of l.days) {
        const w = fromDay + Math.floor((d.day - fromDay) / 7) * 7;
        const cell = (row.weeks[w] ??= { work: 0, cap: 0, byProject: {} });
        cell.work += d.workMin;
        cell.byProject[p.id] = (cell.byProject[p.id] ?? 0) + d.workMin;
      }
      rows.set(l.resourceId, row);
    }
  }
  return { fromDay, weeks, rows: [...rows.values()], projectCodes: Object.fromEntries(names) };
}
