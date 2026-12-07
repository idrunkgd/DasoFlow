/**
 * Cohérence statut ↔ avancement d'une tâche (tâches simples uniquement) :
 *  - avancement porté à 100 %          → statut de catégorie « Terminée » ;
 *  - avancement < 100 % sur une tâche terminée → « En cours » (ou « À faire » à 0 %) ;
 *  - statut « Terminée » choisi          → avancement 100 % ;
 *  - tâche terminée remise à un autre statut (sauf Annulée) → avancement 0 % (À faire) ou 50 % (autre).
 * Les opérations sont complétées avant application : l'annulation (Ctrl+Z) restaure donc les deux champs.
 */
import type { ProjectSnapshot, StatusCategory, StatusDTO, TaskFields } from "./model";
import type { Op } from "./ops";

export function syncStatusOps(snap: ProjectSnapshot, ops: Op[]): Op[] {
  if (!snap.statuses.length || !ops.some((o) => o.op === "task.update" && ("percentComplete" in o.patch || "statusId" in o.patch))) return ops;
  const byId = new Map(snap.statuses.map((s) => [s.id, s]));
  const sorted = [...snap.statuses].sort((a, b) => a.order - b.order);
  const first = (c: StatusCategory): StatusDTO | undefined => sorted.find((s) => s.category === c);
  const cat = (id: string | null | undefined) => (id ? byId.get(id)?.category : undefined);
  const tasks = new Map(snap.tasks.map((t) => [t.id, t]));
  // État courant de chaque tâche au fil des opérations du lot.
  const state = new Map<string, { pct: number; status: string | null }>();

  return ops.map((o) => {
    if (o.op !== "task.update") return o;
    const t = tasks.get(o.id);
    if (!t || t.isSummary) return o;
    const cur = state.get(o.id) ?? { pct: t.percentComplete, status: t.statusId };
    const patch: Partial<TaskFields> = { ...o.patch };
    const hasPct = patch.percentComplete !== undefined;
    const hasStatus = "statusId" in patch;
    const pct = hasPct ? patch.percentComplete! : cur.pct;
    const status = hasStatus ? (patch.statusId ?? null) : cur.status;

    if (hasStatus && !hasPct) {
      const before = cat(cur.status);
      const after = cat(status);
      if (after === "DONE" && pct < 100) patch.percentComplete = 100;
      else if (before === "DONE" && after !== "DONE" && after !== "CANCELLED" && pct >= 100) patch.percentComplete = after === "TODO" || !after ? 0 : 50;
    } else if (hasPct && !hasStatus) {
      const c = cat(status);
      if (pct >= 100 && c !== "DONE" && c !== "CANCELLED") {
        const done = first("DONE");
        if (done) patch.statusId = done.id;
      } else if (pct < 100 && c === "DONE") {
        patch.statusId = (pct > 0 ? first("IN_PROGRESS") : first("TODO"))?.id ?? null;
      } else if (pct > 0 && pct < 100 && (c === "TODO" || !status)) {
        // Une tâche « À faire » qui avance passe « En cours ».
        const ip = first("IN_PROGRESS");
        if (ip) patch.statusId = ip.id;
      }
    }
    state.set(o.id, { pct: patch.percentComplete ?? pct, status: "statusId" in patch ? (patch.statusId ?? null) : status });
    return patch === o.patch ? o : { ...o, patch };
  });
}
