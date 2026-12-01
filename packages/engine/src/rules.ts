import type { TaskType } from "./types";

/**
 * Règles Travail / Durée / Unités inspirées de MS Project.
 *
 * Modèle : chaque affectation a ses unités u (1 = 100 %) et son travail w (minutes).
 * Sa durée propre vaut w / u. La durée de la tâche est la plus longue durée d'affectation.
 * Sur calendriers identiques et répartition uniforme : Travail = Durée × Σ unités.
 *
 * Voir la matrice complète dans SCHEDULING_ENGINE.md.
 */

export interface AssignmentState {
  resourceId: string;
  units: number;
  workMin: number;
}

export interface WorkState {
  type: TaskType;
  effortDriven: boolean;
  durationMin: number;
  /** Travail estimé lorsqu'il n'y a aucune affectation. */
  workMin: number;
  assignments: AssignmentState[];
}

export type WorkEdit =
  | { kind: "duration"; value: number }
  | { kind: "work"; value: number }
  | { kind: "units"; resourceId: string; value: number }
  | { kind: "addAssignment"; resourceId: string; units: number }
  | { kind: "removeAssignment"; resourceId: string }
  | { kind: "type"; value: TaskType }
  | { kind: "effortDriven"; value: boolean };

export interface WorkEditResult {
  state: WorkState;
  /** Identifiant de la règle appliquée (traçabilité, journal d'audit, tests). */
  rule: string;
}

export class WorkRuleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WorkRuleError";
  }
}

const round = (n: number) => Math.round(n);
const roundUnits = (n: number) => Math.round(n * 10_000) / 10_000;

export function totalWork(s: WorkState): number {
  return s.assignments.length ? s.assignments.reduce((a, x) => a + x.workMin, 0) : s.workMin;
}

export function totalUnits(s: WorkState): number {
  return s.assignments.reduce((a, x) => a + x.units, 0);
}

/** Durée induite par les affectations = max(w / u). */
export function durationFromAssignments(assignments: AssignmentState[], fallback: number): number {
  let d = 0;
  let any = false;
  for (const a of assignments) {
    if (a.units <= 0) continue;
    any = true;
    d = Math.max(d, a.workMin / a.units);
  }
  return any ? round(d) : fallback;
}

function finalize(s: WorkState, rule: string): WorkEditResult {
  const assignments = s.assignments.map((a) => ({ ...a, units: roundUnits(a.units), workMin: round(Math.max(0, a.workMin)) }));
  const workMin = assignments.length ? assignments.reduce((x, a) => x + a.workMin, 0) : round(Math.max(0, s.workMin));
  return {
    state: { ...s, durationMin: round(Math.max(0, s.durationMin)), workMin, assignments },
    rule,
  };
}

/** Répartit un travail total entre affectations au prorata des unités ; durée commune = W / U. */
function spreadWork(s: WorkState, W: number): AssignmentState[] {
  const U = totalUnits(s);
  return s.assignments.map((a) => ({ ...a, workMin: U > 0 ? (W * a.units) / U : W / s.assignments.length }));
}

export function applyWorkEdit(input: WorkState, edit: WorkEdit): WorkEditResult {
  const s: WorkState = { ...input, assignments: input.assignments.map((a) => ({ ...a })) };
  const hasAsg = s.assignments.length > 0;

  switch (edit.kind) {
    case "type": {
      // Changer le type ne recalcule rien ; Travail fixe impose Effort Driven.
      return finalize({ ...s, type: edit.value, effortDriven: edit.value === "FIXED_WORK" ? true : s.effortDriven }, "type.no-recalc");
    }
    case "effortDriven": {
      if (!edit.value && s.type === "FIXED_WORK") {
        throw new WorkRuleError("Une tâche à travail fixe est obligatoirement pilotée par l'effort");
      }
      return finalize({ ...s, effortDriven: edit.value }, "effortDriven.no-recalc");
    }
    case "duration": {
      const D = Math.max(0, edit.value);
      if (!hasAsg) return finalize({ ...s, durationMin: D }, "duration.unassigned");
      if (s.type === "FIXED_WORK") {
        if (D === 0) throw new WorkRuleError("Une tâche à travail fixe affectée ne peut pas avoir une durée nulle");
        // Travail conservé, unités recalculées : u = w / D.
        s.assignments = s.assignments.map((a) => ({ ...a, units: a.workMin / D }));
        return finalize({ ...s, durationMin: D }, "duration.fixedWork.recalcUnits");
      }
      // Unités fixes / durée fixe : unités conservées, travail recalculé : w = D × u.
      s.assignments = s.assignments.map((a) => ({ ...a, workMin: D * a.units }));
      return finalize({ ...s, durationMin: D }, `duration.${s.type === "FIXED_UNITS" ? "fixedUnits" : "fixedDuration"}.recalcWork`);
    }
    case "work": {
      const W = Math.max(0, edit.value);
      if (!hasAsg) return finalize({ ...s, workMin: W }, "work.unassigned");
      const oldW = totalWork(s);
      const scale = (a: AssignmentState) => (oldW > 0 ? (a.workMin * W) / oldW : (W * a.units) / Math.max(totalUnits(s), 1e-9));
      if (s.type === "FIXED_DURATION") {
        // Durée conservée, unités recalculées.
        if (s.durationMin === 0) throw new WorkRuleError("Impossible d'affecter du travail à une tâche de durée nulle à durée fixe");
        s.assignments = s.assignments.map((a) => {
          const w = scale(a);
          return { ...a, workMin: w, units: w / s.durationMin };
        });
        return finalize(s, "work.fixedDuration.recalcUnits");
      }
      // Unités fixes / travail fixe : unités conservées, durée recalculée.
      s.assignments = s.assignments.map((a) => ({ ...a, workMin: scale(a) }));
      s.durationMin = durationFromAssignments(s.assignments, s.durationMin);
      return finalize(s, `work.${s.type === "FIXED_UNITS" ? "fixedUnits" : "fixedWork"}.recalcDuration`);
    }
    case "units": {
      const a = s.assignments.find((x) => x.resourceId === edit.resourceId);
      if (!a) throw new WorkRuleError("Affectation introuvable");
      if (edit.value <= 0) throw new WorkRuleError("Les unités doivent être strictement positives");
      a.units = edit.value;
      if (s.type === "FIXED_DURATION") {
        // Durée conservée, travail de l'affectation recalculé.
        a.workMin = s.durationMin * a.units;
        return finalize(s, "units.fixedDuration.recalcWork");
      }
      // Unités fixes / travail fixe : travail conservé, durée recalculée.
      s.durationMin = durationFromAssignments(s.assignments, s.durationMin);
      return finalize(s, `units.${s.type === "FIXED_UNITS" ? "fixedUnits" : "fixedWork"}.recalcDuration`);
    }
    case "addAssignment": {
      if (s.assignments.some((x) => x.resourceId === edit.resourceId)) {
        throw new WorkRuleError("Cette ressource est déjà affectée à la tâche");
      }
      if (edit.units <= 0) throw new WorkRuleError("Les unités doivent être strictement positives");
      if (!hasAsg) {
        // Affectation initiale : jamais de redistribution d'effort.
        if (s.workMin > 0 && s.type !== "FIXED_DURATION") {
          // Un travail estimé existe : il est conservé et la durée en découle.
          s.assignments = [{ resourceId: edit.resourceId, units: edit.units, workMin: s.workMin }];
          s.durationMin = durationFromAssignments(s.assignments, s.durationMin);
          return finalize(s, "assign.initial.keepWork");
        }
        if (s.workMin > 0 && s.type === "FIXED_DURATION" && s.durationMin > 0) {
          s.assignments = [{ resourceId: edit.resourceId, units: s.workMin / s.durationMin, workMin: s.workMin }];
          return finalize(s, "assign.initial.fixedDuration.keepWork");
        }
        s.assignments = [{ resourceId: edit.resourceId, units: edit.units, workMin: s.durationMin * edit.units }];
        return finalize(s, "assign.initial.keepDuration");
      }
      const W = totalWork(s);
      s.assignments.push({ resourceId: edit.resourceId, units: edit.units, workMin: 0 });
      if (s.effortDriven) {
        if (s.type === "FIXED_DURATION") {
          // Durée et travail conservés : les unités de chacun diminuent.
          const U = totalUnits(s);
          s.assignments = s.assignments.map((a) => {
            const w = (W * a.units) / U;
            return { ...a, workMin: w, units: s.durationMin > 0 ? w / s.durationMin : a.units };
          });
          return finalize(s, "assign.add.effortDriven.fixedDuration.recalcUnits");
        }
        // Unités fixes / travail fixe : travail total conservé, réparti ; durée réduite.
        s.assignments = spreadWork(s, W);
        s.durationMin = durationFromAssignments(s.assignments, s.durationMin);
        return finalize(s, `assign.add.effortDriven.${s.type === "FIXED_UNITS" ? "fixedUnits" : "fixedWork"}.recalcDuration`);
      }
      // Non piloté par l'effort : la durée est conservée, le travail augmente.
      const last = s.assignments[s.assignments.length - 1]!;
      last.workMin = s.durationMin * last.units;
      return finalize(s, "assign.add.notEffortDriven.addWork");
    }
    case "removeAssignment": {
      const idx = s.assignments.findIndex((x) => x.resourceId === edit.resourceId);
      if (idx < 0) throw new WorkRuleError("Affectation introuvable");
      const W = totalWork(s);
      const [removed] = s.assignments.splice(idx, 1);
      if (s.assignments.length === 0) {
        // Dernière ressource retirée : le travail devient une estimation, la durée reste.
        return finalize({ ...s, workMin: removed!.workMin }, "assign.remove.last.keepDuration");
      }
      if (s.effortDriven) {
        if (s.type === "FIXED_DURATION") {
          const U = totalUnits(s);
          s.assignments = s.assignments.map((a) => {
            const w = (W * a.units) / U;
            return { ...a, workMin: w, units: s.durationMin > 0 ? w / s.durationMin : a.units };
          });
          return finalize(s, "assign.remove.effortDriven.fixedDuration.recalcUnits");
        }
        s.assignments = spreadWork(s, W);
        s.durationMin = durationFromAssignments(s.assignments, s.durationMin);
        return finalize(s, `assign.remove.effortDriven.${s.type === "FIXED_UNITS" ? "fixedUnits" : "fixedWork"}.recalcDuration`);
      }
      if (s.type === "FIXED_UNITS") {
        s.durationMin = durationFromAssignments(s.assignments, s.durationMin);
      }
      return finalize(s, "assign.remove.notEffortDriven.removeWork");
    }
  }
}
