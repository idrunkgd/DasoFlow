import { describe, expect, it } from "vitest";
import { applyOps, invertOps, OpError, type Op } from "@/lib/ops";
import { recompute } from "@/lib/schedule";
import { syncStatusOps } from "@/lib/status-sync";
import type { ProjectSnapshot } from "@/lib/model";
import { emptySnapshot } from "./fixtures";

const STATUSES = [
  { id: "todo", name: "À faire", category: "TODO" as const, color: "#999", order: 1 },
  { id: "ip", name: "En cours", category: "IN_PROGRESS" as const, color: "#00f", order: 2 },
  { id: "done", name: "Terminée", category: "DONE" as const, color: "#0f0", order: 6 },
  { id: "x", name: "Annulée", category: "CANCELLED" as const, color: "#666", order: 7 },
];
const base = (): ProjectSnapshot => {
  const s = recompute(applyOps({ ...emptySnapshot(), statuses: STATUSES }, [{ op: "task.create", task: { id: "T", parentId: null, order: 1, name: "T" } }, { op: "task.create", task: { id: "C", parentId: "T", order: 1, name: "C" } }]));
  return s;
};
/** Comme le store : complète, applique, et renvoie aussi l'inverse. */
const run = (s: ProjectSnapshot, raw: Op[]) => {
  const ops = syncStatusOps(s, raw);
  return { next: recompute(applyOps(s, ops)), inverse: invertOps(s, ops) };
};
const task = (s: ProjectSnapshot, id: string) => s.tasks.find((t) => t.id === id)!;

describe("Statut ↔ avancement", () => {
  it("100 % → Terminée ; retour sous 100 % → En cours (ou À faire à 0 %)", () => {
    let s = base();
    s = run(s, [{ op: "task.update", id: "C", patch: { percentComplete: 100 } }]).next;
    expect(task(s, "C").statusId).toBe("done");
    s = run(s, [{ op: "task.update", id: "C", patch: { percentComplete: 60 } }]).next;
    expect(task(s, "C").statusId).toBe("ip");
    s = run(s, [{ op: "task.update", id: "C", patch: { percentComplete: 100 } }]).next;
    s = run(s, [{ op: "task.update", id: "C", patch: { percentComplete: 0 } }]).next;
    expect(task(s, "C").statusId).toBe("todo");
  });

  it("une tâche « À faire » qui avance passe « En cours »", () => {
    const s = run(base(), [{ op: "task.update", id: "C", patch: { percentComplete: 30 } }]).next;
    expect(task(s, "C").statusId).toBe("ip");
  });

  it("statut Terminée → 100 % ; sortie de Terminée → 0 % (À faire) ou 50 % (autre)", () => {
    let s = run(base(), [{ op: "task.update", id: "C", patch: { statusId: "done" } }]).next;
    expect(task(s, "C").percentComplete).toBe(100);
    s = run(s, [{ op: "task.update", id: "C", patch: { statusId: "ip" } }]).next;
    expect(task(s, "C").percentComplete).toBe(50);
    s = run(s, [{ op: "task.update", id: "C", patch: { statusId: "done" } }]).next;
    s = run(s, [{ op: "task.update", id: "C", patch: { statusId: "todo" } }]).next;
    expect(task(s, "C").percentComplete).toBe(0);
  });

  it("Annulée et les modifications explicites des deux champs sont respectées ; récapitulatives ignorées", () => {
    let s = run(base(), [{ op: "task.update", id: "C", patch: { statusId: "x" } }]).next;
    s = run(s, [{ op: "task.update", id: "C", patch: { percentComplete: 100 } }]).next;
    expect(task(s, "C").statusId).toBe("x");
    s = run(s, [{ op: "task.update", id: "C", patch: { statusId: "ip", percentComplete: 100 } }]).next;
    expect(task(s, "C")).toMatchObject({ statusId: "ip", percentComplete: 100 });
    const ops = syncStatusOps(s, [{ op: "task.update", id: "T", patch: { statusId: "done" } }]);
    expect(ops[0]).toEqual({ op: "task.update", id: "T", patch: { statusId: "done" } });
  });

  it("Ctrl+Z restaure statut et avancement ensemble", () => {
    const s0 = base();
    const { next, inverse } = run(s0, [{ op: "task.update", id: "C", patch: { percentComplete: 100 } }]);
    expect(task(next, "C").statusId).toBe("done");
    const back = recompute(applyOps(next, inverse));
    expect(task(back, "C")).toMatchObject({ percentComplete: 0, statusId: null });
  });
});

describe("Checklist", () => {
  it("créer, cocher, renommer, supprimer, avec annulation exacte", () => {
    let s = base();
    const r1 = run(s, [
      { op: "check.create", item: { id: "k1", taskId: "C", text: "  Vérifier le câblage " } },
      { op: "check.create", item: { id: "k2", taskId: "C", text: "Essai à vide" } },
    ]);
    s = r1.next;
    expect(s.checklist.map((c) => [c.text, c.order])).toEqual([
      ["Vérifier le câblage", 0],
      ["Essai à vide", 1],
    ]);
    const r2 = run(s, [{ op: "check.update", id: "k1", patch: { done: true, text: "Câblage vérifié" } }]);
    expect(r2.next.checklist[0]).toMatchObject({ done: true, text: "Câblage vérifié" });
    expect(recompute(applyOps(r2.next, r2.inverse)).checklist[0]).toMatchObject({ done: false, text: "Vérifier le câblage" });
    const r3 = run(r2.next, [{ op: "check.delete", id: "k2" }]);
    expect(r3.next.checklist).toHaveLength(1);
    expect(recompute(applyOps(r3.next, r3.inverse)).checklist.map((c) => c.id).sort()).toEqual(["k1", "k2"]);
  });

  it("validation, et suppression / restauration avec la tâche", () => {
    const s = base();
    expect(() => applyOps(s, [{ op: "check.create", item: { id: "k", taskId: "nope", text: "a" } }])).toThrow(OpError);
    expect(() => applyOps(s, [{ op: "check.create", item: { id: "k", taskId: "C", text: "   " } }])).toThrow(OpError);
    const withItem = run(s, [{ op: "check.create", item: { id: "k", taskId: "C", text: "a" } }]).next;
    const del = run(withItem, [{ op: "task.delete", id: "T" }]);
    expect(del.next.checklist).toHaveLength(0);
    expect(recompute(applyOps(del.next, del.inverse)).checklist.map((c) => c.id)).toEqual(["k"]);
  });
});
