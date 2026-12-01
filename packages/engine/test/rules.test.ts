import { describe, expect, it } from "vitest";
import { applyWorkEdit, type WorkState, WorkRuleError } from "../src/rules";

const H = 60;
const D = 480;

function st(p: Partial<WorkState> = {}): WorkState {
  return { type: "FIXED_UNITS", effortDriven: true, durationMin: 10 * D, workMin: 0, assignments: [], ...p };
}

describe("Exemple du cahier des charges", () => {
  it("80 h, 1 ressource à 100 % → 10 j ; + 1 ressource à 100 % (unités fixes, effort) → 5 j, 80 h", () => {
    let s = applyWorkEdit(st({ workMin: 80 * H }), { kind: "addAssignment", resourceId: "r1", units: 1 }).state;
    expect(s.durationMin).toBe(10 * D);
    expect(s.workMin).toBe(80 * H);
    const r = applyWorkEdit(s, { kind: "addAssignment", resourceId: "r2", units: 1 });
    s = r.state;
    expect(r.rule).toBe("assign.add.effortDriven.fixedUnits.recalcDuration");
    expect(s.durationMin).toBe(5 * D);
    expect(s.workMin).toBe(80 * H);
    expect(s.assignments.map((a) => a.workMin)).toEqual([40 * H, 40 * H]);
  });
});

describe("Affectation initiale", () => {
  it.each(["FIXED_UNITS", "FIXED_WORK", "FIXED_DURATION"] as const)("%s sans travail estimé : durée conservée, travail = D × U", (type) => {
    const r = applyWorkEdit(st({ type, durationMin: 4 * D }), { kind: "addAssignment", resourceId: "r", units: 0.5 });
    expect(r.state.durationMin).toBe(4 * D);
    expect(r.state.workMin).toBe(2 * D);
    expect(r.rule).toBe("assign.initial.keepDuration");
  });

  it("Durée fixe avec travail estimé : unités déduites", () => {
    const r = applyWorkEdit(st({ type: "FIXED_DURATION", durationMin: 4 * D, workMin: 2 * D }), { kind: "addAssignment", resourceId: "r", units: 1 });
    expect(r.state.assignments[0]!.units).toBe(0.5);
    expect(r.state.durationMin).toBe(4 * D);
  });
});

/** Tâche de 10 j avec r1 à 100 % (80 h). */
const base = (type: WorkState["type"], effortDriven = true): WorkState =>
  st({ type, effortDriven, durationMin: 10 * D, assignments: [{ resourceId: "r1", units: 1, workMin: 10 * D }] });

describe("Matrice : modification de la durée (10 j → 5 j)", () => {
  it("Unités fixes → travail recalculé (40 h)", () => {
    const r = applyWorkEdit(base("FIXED_UNITS"), { kind: "duration", value: 5 * D });
    expect([r.state.durationMin, r.state.workMin, r.state.assignments[0]!.units]).toEqual([5 * D, 5 * D, 1]);
  });
  it("Durée fixe → travail recalculé (40 h)", () => {
    const r = applyWorkEdit(base("FIXED_DURATION"), { kind: "duration", value: 5 * D });
    expect([r.state.durationMin, r.state.workMin, r.state.assignments[0]!.units]).toEqual([5 * D, 5 * D, 1]);
  });
  it("Travail fixe → unités recalculées (200 %)", () => {
    const r = applyWorkEdit(base("FIXED_WORK"), { kind: "duration", value: 5 * D });
    expect([r.state.durationMin, r.state.workMin, r.state.assignments[0]!.units]).toEqual([5 * D, 10 * D, 2]);
  });
});

describe("Matrice : modification du travail (80 h → 160 h)", () => {
  it("Unités fixes → durée recalculée (20 j)", () => {
    const r = applyWorkEdit(base("FIXED_UNITS"), { kind: "work", value: 160 * H });
    expect([r.state.durationMin, r.state.assignments[0]!.units]).toEqual([20 * D, 1]);
  });
  it("Travail fixe → durée recalculée (20 j)", () => {
    const r = applyWorkEdit(base("FIXED_WORK"), { kind: "work", value: 160 * H });
    expect([r.state.durationMin, r.state.assignments[0]!.units]).toEqual([20 * D, 1]);
  });
  it("Durée fixe → unités recalculées (200 %)", () => {
    const r = applyWorkEdit(base("FIXED_DURATION"), { kind: "work", value: 160 * H });
    expect([r.state.durationMin, r.state.assignments[0]!.units]).toEqual([10 * D, 2]);
  });
});

describe("Matrice : modification des unités (100 % → 50 %)", () => {
  it("Unités fixes → durée recalculée (20 j), travail conservé", () => {
    const r = applyWorkEdit(base("FIXED_UNITS"), { kind: "units", resourceId: "r1", value: 0.5 });
    expect([r.state.durationMin, r.state.workMin]).toEqual([20 * D, 10 * D]);
  });
  it("Travail fixe → durée recalculée (20 j), travail conservé", () => {
    const r = applyWorkEdit(base("FIXED_WORK"), { kind: "units", resourceId: "r1", value: 0.5 });
    expect([r.state.durationMin, r.state.workMin]).toEqual([20 * D, 10 * D]);
  });
  it("Durée fixe → travail recalculé (40 h), durée conservée", () => {
    const r = applyWorkEdit(base("FIXED_DURATION"), { kind: "units", resourceId: "r1", value: 0.5 });
    expect([r.state.durationMin, r.state.workMin]).toEqual([10 * D, 5 * D]);
  });
});

describe("Matrice : ajout d'une 2e ressource à 100 %", () => {
  it("Unités fixes, effort → 5 j, 80 h", () => {
    const r = applyWorkEdit(base("FIXED_UNITS", true), { kind: "addAssignment", resourceId: "r2", units: 1 });
    expect([r.state.durationMin, r.state.workMin]).toEqual([5 * D, 10 * D]);
  });
  it("Travail fixe (toujours effort) → 5 j, 80 h", () => {
    const r = applyWorkEdit(base("FIXED_WORK", true), { kind: "addAssignment", resourceId: "r2", units: 1 });
    expect([r.state.durationMin, r.state.workMin]).toEqual([5 * D, 10 * D]);
  });
  it("Durée fixe, effort → 10 j, 80 h, unités 50 % chacune", () => {
    const r = applyWorkEdit(base("FIXED_DURATION", true), { kind: "addAssignment", resourceId: "r2", units: 1 });
    expect([r.state.durationMin, r.state.workMin]).toEqual([10 * D, 10 * D]);
    expect(r.state.assignments.map((a) => a.units)).toEqual([0.5, 0.5]);
  });
  it("Unités fixes, sans effort → 10 j, 160 h", () => {
    const r = applyWorkEdit(base("FIXED_UNITS", false), { kind: "addAssignment", resourceId: "r2", units: 1 });
    expect([r.state.durationMin, r.state.workMin]).toEqual([10 * D, 20 * D]);
  });
  it("Durée fixe, sans effort → 10 j, 160 h", () => {
    const r = applyWorkEdit(base("FIXED_DURATION", false), { kind: "addAssignment", resourceId: "r2", units: 1 });
    expect([r.state.durationMin, r.state.workMin]).toEqual([10 * D, 20 * D]);
  });
  it("affectations partielles : 100 % + 50 % → 80 h réparties 2/3 – 1/3", () => {
    const r = applyWorkEdit(base("FIXED_UNITS", true), { kind: "addAssignment", resourceId: "r2", units: 0.5 });
    expect(r.state.assignments.map((a) => a.workMin)).toEqual([3200, 1600]);
    expect(r.state.durationMin).toBe(3200);
  });
});

describe("Matrice : retrait d'une ressource", () => {
  const two = (type: WorkState["type"], effortDriven: boolean): WorkState =>
    applyWorkEdit(base(type, effortDriven), { kind: "addAssignment", resourceId: "r2", units: 1 }).state;

  it("Unités fixes, effort : retour à 10 j, 80 h", () => {
    const r = applyWorkEdit(two("FIXED_UNITS", true), { kind: "removeAssignment", resourceId: "r2" });
    expect([r.state.durationMin, r.state.workMin]).toEqual([10 * D, 10 * D]);
  });
  it("Unités fixes, sans effort : 10 j, 80 h (travail de r2 retiré)", () => {
    const r = applyWorkEdit(two("FIXED_UNITS", false), { kind: "removeAssignment", resourceId: "r2" });
    expect([r.state.durationMin, r.state.workMin]).toEqual([10 * D, 10 * D]);
  });
  it("Durée fixe, effort : unités restaurées à 100 %", () => {
    const r = applyWorkEdit(two("FIXED_DURATION", true), { kind: "removeAssignment", resourceId: "r2" });
    expect(r.state.assignments[0]!.units).toBe(1);
    expect(r.state.durationMin).toBe(10 * D);
  });
  it("dernière ressource : la durée reste, le travail devient une estimation", () => {
    const r = applyWorkEdit(base("FIXED_UNITS"), { kind: "removeAssignment", resourceId: "r1" });
    expect([r.state.durationMin, r.state.workMin, r.state.assignments.length]).toEqual([10 * D, 10 * D, 0]);
  });
});

describe("Type et Effort Driven", () => {
  it("changer de type ne recalcule rien ; Travail fixe force l'effort", () => {
    const r = applyWorkEdit(base("FIXED_UNITS", false), { kind: "type", value: "FIXED_WORK" });
    expect(r.state.effortDriven).toBe(true);
    expect([r.state.durationMin, r.state.workMin]).toEqual([10 * D, 10 * D]);
  });
  it("refuse de désactiver l'effort sur Travail fixe", () => {
    expect(() => applyWorkEdit(base("FIXED_WORK"), { kind: "effortDriven", value: false })).toThrow(WorkRuleError);
  });
  it("refuse une ressource en double et des unités nulles", () => {
    expect(() => applyWorkEdit(base("FIXED_UNITS"), { kind: "addAssignment", resourceId: "r1", units: 1 })).toThrow(WorkRuleError);
    expect(() => applyWorkEdit(base("FIXED_UNITS"), { kind: "units", resourceId: "r1", value: 0 })).toThrow(WorkRuleError);
  });
});
