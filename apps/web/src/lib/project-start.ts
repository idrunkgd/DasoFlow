/**
 * Une tâche automatique ne peut pas commencer avant le début du projet. Quand l'utilisateur place une tâche
 * plus tôt (date de début saisie, barre déplacée, contrainte, mode manuel), le début du projet recule
 * jusqu'à cette date au lieu de ramener silencieusement la tâche. Ctrl+Z annule les deux ensemble.
 */
import type { ProjectSnapshot } from "./model";
import type { Op } from "./ops";

export function syncProjectStartOps(snap: ProjectSnapshot, ops: Op[]): Op[] {
  if (ops.some((o) => o.op === "project.start")) return ops;
  const start = snap.project.startDate.slice(0, 10);
  let earliest: string | null = null;
  const consider = (d: string | null | undefined) => {
    if (!d) return;
    const day = d.slice(0, 10);
    if (day < start && (!earliest || day < earliest)) earliest = day;
  };
  for (const o of ops) {
    if (o.op === "task.update") {
      const p = o.patch;
      if ((p.constraintType === "SNET" || p.constraintType === "MSO" || (p.constraintType === undefined && p.constraintDate)) && p.constraintDate) consider(p.constraintDate);
      if (p.manualStart) consider(p.manualStart);
    } else if (o.op === "task.create") {
      const t = o.task;
      if (t.constraintDate && (t.constraintType === "SNET" || t.constraintType === "MSO")) consider(t.constraintDate);
      if (t.manualStart) consider(t.manualStart);
    }
  }
  if (!earliest) return ops;
  return [{ op: "project.start", startDate: `${earliest}T08:00` }, ...ops];
}
