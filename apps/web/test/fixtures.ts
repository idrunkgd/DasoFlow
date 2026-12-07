import { belgianCalendar } from "@dasoflow/engine";
import type { ProjectSnapshot } from "@/lib/model";
import { recompute } from "@/lib/schedule";

export function emptySnapshot(): ProjectSnapshot {
  const be = belgianCalendar("cal", 2026, 2028);
  return recompute({
    project: {
      id: "p1", code: "T", name: "Test", description: "", clientId: null, clientName: null, managerId: null,
      startDate: "2026-03-02T08:00", statusDate: null, priority: 500, status: "ACTIVE", calendarId: "cal",
      color: "#3434E8", purchaseBudget: null,
    structure: { levels: ["Workpackage", "Livrable", "Tâche", "Sous-tâche"], taskLevel: 3 },
    budget: null, currency: "EUR", archived: false, isTemplate: false, nextTaskNum: 1, version: 0,
    },
    tasks: [], dependencies: [], assignments: [],
    resources: [
      { id: "r1", name: "Thomas Dubois", initials: "TD", type: "WORK", jobTitle: "", department: "", skills: [], calendarId: null, maxUnits: 1, costPerHour: 100, color: "#000", active: true },
      { id: "r2", name: "Élise Martin", initials: "EM", type: "WORK", jobTitle: "", department: "", skills: [], calendarId: null, maxUnits: 1, costPerHour: 80, color: "#000", active: true },
    ],
    calendars: [{ id: "cal", name: be.name, projectId: null, baseId: null, week: be.week as [number, number][][], minutesPerDay: 480, minutesPerWeek: 2400, daysPerMonth: 20, isDefault: true, exceptions: be.exceptions.map((e, i) => ({ id: `e${i}`, name: e.name ?? "", start: e.start, end: e.end, working: false, intervals: null })) }],
    statuses: [], labels: [], taskLabels: [], mindmap: [],
    purchases: [], checklist: [], members: [], scheduleConflicts: [], projectFinish: null,
  });
}
