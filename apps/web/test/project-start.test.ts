import { describe, expect, it } from "vitest";
import { applyOps, invertOps } from "@/lib/ops";
import { syncProjectStartOps } from "@/lib/project-start";
import { recompute } from "@/lib/schedule";
import { emptySnapshot } from "./fixtures";

describe("Début du projet suivant les tâches placées plus tôt", () => {
  const base = () => recompute(applyOps(emptySnapshot(), [{ op: "task.create", task: { id: "T", parentId: null, order: 1, name: "T" } }]));

  it("une date de début antérieure recule le début du projet ; la tâche commence bien à cette date", () => {
    const s0 = base();
    expect(s0.project.startDate.slice(0, 10)).toBe("2026-03-02");
    const ops = syncProjectStartOps(s0, [{ op: "task.update", id: "T", patch: { constraintType: "SNET", constraintDate: "2026-02-16T08:00" } }]);
    expect(ops[0]).toEqual({ op: "project.start", startDate: "2026-02-16T08:00" });
    const s1 = recompute(applyOps(s0, ops));
    expect(s1.project.startDate).toBe("2026-02-16T08:00");
    expect(s1.tasks[0]!.start).toBe("2026-02-16T08:00");
    // Ctrl+Z : début du projet et tâche reviennent ensemble
    const back = recompute(applyOps(s1, invertOps(s0, ops)));
    expect(back.project.startDate).toBe(s0.project.startDate);
    expect(back.tasks[0]!.start).toBe(s0.tasks[0]!.start);
  });

  it("rien ne change pour une date postérieure, ni quand l'opération est déjà présente", () => {
    const s0 = base();
    const later = [{ op: "task.update" as const, id: "T", patch: { constraintType: "SNET" as const, constraintDate: "2026-04-01T08:00" } }];
    expect(syncProjectStartOps(s0, later)).toBe(later);
    const explicit = [{ op: "project.start" as const, startDate: "2026-01-05T08:00" }, ...later];
    expect(syncProjectStartOps(s0, explicit)).toBe(explicit);
  });

  it("tâche manuelle et création de tâche datée plus tôt", () => {
    const s0 = base();
    expect(syncProjectStartOps(s0, [{ op: "task.update", id: "T", patch: { mode: "MANUAL", manualStart: "2026-01-12T08:00" } }])[0]).toEqual({ op: "project.start", startDate: "2026-01-12T08:00" });
    expect(syncProjectStartOps(s0, [{ op: "task.create", task: { id: "N", parentId: null, order: 2, name: "N", constraintType: "SNET", constraintDate: "2026-02-02T08:00" } }])[0]).toEqual({ op: "project.start", startDate: "2026-02-02T08:00" });
  });
});
