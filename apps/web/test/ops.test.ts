import { describe, expect, it } from "vitest";
import { applyOps, invertOps, OpError, type Op } from "@/lib/ops";
import { recompute } from "@/lib/schedule";
import { emptySnapshot } from "./fixtures";

const run = (ops: Op[], base = emptySnapshot()) => recompute(applyOps(base, ops));
const create = (id: string, parentId: string | null, order: number, extra: Record<string, unknown> = {}): Op => ({ op: "task.create", task: { id, parentId, order, name: id, ...extra } });

describe("Modèle unique : structure WBS", () => {
  it("création hiérarchique, WBS et numéros immuables", () => {
    const s = run([create("A", null, 1), create("A1", "A", 1), create("A2", "A", 2), create("B", null, 2)]);
    expect(s.tasks.map((t) => `${t.wbs}:${t.id}#${t.num}`)).toEqual(["1:A#1", "1.1:A1#2", "1.2:A2#3", "2:B#4"]);
    expect(s.tasks.find((t) => t.id === "A")!.isSummary).toBe(true);
  });

  it("déplacement d'une branche : le WBS change, le numéro reste", () => {
    let s = run([create("A", null, 1), create("A1", "A", 1), create("B", null, 2)]);
    s = run([{ op: "task.move", id: "A1", parentId: "B", order: 1 }], s);
    const a1 = s.tasks.find((t) => t.id === "A1")!;
    expect(a1.wbs).toBe("2.1");
    expect(a1.num).toBe(2);
  });

  it("refuse de déplacer une tâche dans sa propre descendance", () => {
    const s = run([create("A", null, 1), create("A1", "A", 1)]);
    expect(() => applyOps(s, [{ op: "task.move", id: "A", parentId: "A1", order: 1 }])).toThrow(OpError);
  });

  it("supprimer une récapitulative supprime ses sous-tâches et leurs liens", () => {
    let s = run([create("A", null, 1), create("A1", "A", 1), create("B", null, 2)]);
    s = run([{ op: "dep.create", dep: { id: "d", predecessorId: "A1", successorId: "B", type: "FS", lagMin: 0 } }], s);
    s = run([{ op: "task.delete", id: "A" }], s);
    expect(s.tasks.map((t) => t.id)).toEqual(["B"]);
    expect(s.dependencies).toHaveLength(0);
  });

  it("une tâche peut exister sans date ni durée (brainstorming)", () => {
    const s = run([create("U", null, 1, { mode: "UNSCHEDULED" })]);
    expect(s.tasks[0]!.start).toBeNull();
  });
});

describe("Dépendances", () => {
  it("refuse un cycle, y compris via la hiérarchie", () => {
    const s = run([create("A", null, 1), create("B", null, 2), create("P", null, 3), create("C", "P", 1), { op: "dep.create", dep: { id: "d1", predecessorId: "A", successorId: "B", type: "FS", lagMin: 0 } }]);
    expect(() => applyOps(s, [{ op: "dep.create", dep: { id: "d2", predecessorId: "B", successorId: "A", type: "FS", lagMin: 0 } }])).toThrow(/boucle/);
    expect(() => applyOps(s, [{ op: "dep.create", dep: { id: "d3", predecessorId: "P", successorId: "C", type: "FS", lagMin: 0 } }])).toThrow(/boucle/);
  });
});

describe("Affectations via les règles du moteur", () => {
  it("80 h, effort, 2 ressources → 5 j", () => {
    let s = run([create("T", null, 1, { durationMin: 4800, effortDriven: true })]);
    s = run([{ op: "assign.set", taskId: "T", resourceId: "r1", units: 1 }], s);
    s = run([{ op: "assign.set", taskId: "T", resourceId: "r2", units: 1 }], s);
    const t = s.tasks[0]!;
    expect(t.durationMin).toBe(2400);
    expect(t.computedWorkMin).toBe(4800);
    expect(t.finish).toBe("2026-03-06T17:00");
    expect(t.cost).toBe(40 * 100 + 40 * 80);
  });

  it("une récapitulative ne peut pas recevoir d'affectation", () => {
    const s = run([create("A", null, 1), create("A1", "A", 1)]);
    expect(() => applyOps(s, [{ op: "assign.set", taskId: "A", resourceId: "r1", units: 1 }])).toThrow(OpError);
  });
});

describe("Annuler / rétablir", () => {
  const scenarios: [string, Op[]][] = [
    ["création", [create("X", "A", 2)]],
    ["renommage", [{ op: "task.update", id: "A1", patch: { name: "Renommée" } }]],
    ["déplacement", [{ op: "task.move", id: "A1", parentId: null, order: 3 }]],
    ["suppression de branche", [{ op: "task.delete", id: "A" }]],
    ["lien", [{ op: "dep.create", dep: { id: "d9", predecessorId: "A", successorId: "B", type: "SS", lagMin: 480 } }]],
    ["affectation", [{ op: "assign.set", taskId: "A1", resourceId: "r1", units: 0.5 }]],
    ["durée", [{ op: "task.work", id: "B", field: "duration", value: 1440 }]],
    ["repli Mind Map", [{ op: "mindmap.update", taskId: "A", patch: { collapsed: true } }]],
  ];
  it.each(scenarios)("%s : appliquer puis annuler restaure l'état", (_n, ops) => {
    const base = run([create("A", null, 1), create("A1", "A", 1), create("B", null, 2), { op: "dep.create", dep: { id: "d0", predecessorId: "A1", successorId: "B", type: "FS", lagMin: 0 } }]);
    const inv = invertOps(base, ops);
    const after = run(ops, base);
    const back = run(inv, after);
    const norm = (s: typeof base) => JSON.stringify({ t: s.tasks.map(({ num: _n, ...t }) => t).sort((a, b) => a.id.localeCompare(b.id)), d: s.dependencies, a: s.assignments.map(({ id: _i, ...a }) => a), m: s.mindmap.filter((m) => m.collapsed) });
    expect(norm(back)).toBe(norm(base));
  });
});
