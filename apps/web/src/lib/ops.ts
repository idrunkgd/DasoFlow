/**
 * Opérations de modification d'un projet. Même implémentation côté client (mise à jour
 * optimiste instantanée de toutes les vues) et côté serveur (validation et persistance).
 */
import { applyWorkEdit, findCycle, type DependencyType, type WorkState } from "@dasoflow/engine";
import {
  DEFAULT_TASK_FIELDS,
  EMPTY_COMPUTED,
  type AssignmentDTO,
  type ChecklistItemDTO,
  type DependencyDTO,
  type MindMapDTO,
  type PurchaseDTO,
  type PurchaseFields,
  type ProjectSnapshot,
  type TaskDTO,
  type TaskFields,
} from "./model";
import { toEngineTask } from "./schedule";

export type Op =
  | { op: "task.create"; task: { id: string; parentId: string | null; order: number; num?: number } & Partial<TaskFields> }
  | { op: "task.update"; id: string; patch: Partial<TaskFields> }
  | { op: "task.move"; id: string; parentId: string | null; order: number }
  | { op: "task.delete"; id: string }
  | { op: "task.restore"; tasks: TaskDTO[]; dependencies: DependencyDTO[]; assignments: AssignmentDTO[]; mindmap: MindMapDTO[]; purchases?: PurchaseDTO[]; checklist?: ChecklistItemDTO[] }
  | { op: "check.create"; item: { id: string; taskId: string; text: string; done?: boolean; order?: number } }
  | { op: "check.update"; id: string; patch: Partial<Pick<ChecklistItemDTO, "text" | "done" | "order">> }
  | { op: "check.delete"; id: string }
  /** Date de début du projet (avancée automatiquement quand une tâche est placée plus tôt). */
  | { op: "project.start"; startDate: string }
  | { op: "purchase.create"; purchase: Pick<PurchaseDTO, "id"> & Partial<PurchaseFields> }
  | { op: "purchase.update"; id: string; patch: Partial<PurchaseFields> }
  | { op: "purchase.delete"; id: string }
  | { op: "task.work"; id: string; field: "duration" | "work"; value: number }
  | { op: "dep.create"; dep: DependencyDTO }
  | { op: "dep.update"; id: string; patch: Partial<Pick<DependencyDTO, "type" | "lagMin">> }
  | { op: "dep.delete"; id: string }
  | { op: "assign.set"; taskId: string; resourceId: string; units: number; id?: string }
  | { op: "assign.remove"; taskId: string; resourceId: string }
  | { op: "assign.restore"; taskId: string; durationMin: number; workMin: number; assignments: AssignmentDTO[] }
  | { op: "mindmap.update"; taskId: string; patch: Partial<Omit<MindMapDTO, "taskId">> }
  | { op: "label.set"; taskId: string; labelIds: string[] };

export class OpError extends Error {
  constructor(
    message: string,
    readonly code = "INVALID_OPERATION",
  ) {
    super(message);
    this.name = "OpError";
  }
}

const uuid = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
export const newId = uuid;

function descendants(tasks: TaskDTO[], id: string): Set<string> {
  const byParent = new Map<string | null, TaskDTO[]>();
  for (const t of tasks) {
    const l = byParent.get(t.parentId) ?? [];
    l.push(t);
    byParent.set(t.parentId, l);
  }
  const out = new Set<string>([id]);
  const stack = [id];
  while (stack.length) {
    const cur = stack.pop()!;
    for (const k of byParent.get(cur) ?? []) {
      if (!out.has(k.id)) {
        out.add(k.id);
        stack.push(k.id);
      }
    }
  }
  return out;
}

export function subtree(snap: ProjectSnapshot, id: string): Set<string> {
  return descendants(snap.tasks, id);
}

function workStateOf(snap: ProjectSnapshot, t: TaskDTO): WorkState {
  return {
    type: t.type,
    effortDriven: t.effortDriven,
    durationMin: t.durationMin,
    workMin: t.workMin,
    assignments: snap.assignments.filter((a) => a.taskId === t.id).map((a) => ({ resourceId: a.resourceId, units: a.units, workMin: a.workMin })),
  };
}

function writeWorkState(snap: ProjectSnapshot, t: TaskDTO, s: WorkState, ids: Map<string, string>) {
  t.durationMin = s.durationMin;
  t.workMin = s.workMin;
  const others = snap.assignments.filter((a) => a.taskId !== t.id);
  const prev = new Map(snap.assignments.filter((a) => a.taskId === t.id).map((a) => [a.resourceId, a]));
  snap.assignments = [
    ...others,
    ...s.assignments.map((a) => ({
      id: prev.get(a.resourceId)?.id ?? ids.get(a.resourceId) ?? uuid(),
      taskId: t.id,
      resourceId: a.resourceId,
      units: a.units,
      workMin: a.workMin,
      actualWorkMin: prev.get(a.resourceId)?.actualWorkMin ?? 0,
    })),
  ];
}

function sanitizePatch(patch: Partial<TaskFields>): Partial<TaskFields> {
  const out: Partial<TaskFields> = {};
  for (const [k, v] of Object.entries(patch)) {
    if (k in DEFAULT_TASK_FIELDS && v !== undefined) (out as Record<string, unknown>)[k] = v;
  }
  if (out.percentComplete !== undefined) out.percentComplete = Math.min(100, Math.max(0, Number(out.percentComplete) || 0));
  if (out.durationMin !== undefined) out.durationMin = Math.max(0, Math.round(out.durationMin));
  if (out.name !== undefined) out.name = String(out.name).slice(0, 500);
  return out;
}

/** Applique une opération sur l'instantané (mutation en place d'un clone). */
function applyOne(snap: ProjectSnapshot, op: Op) {
  const find = (id: string) => {
    const t = snap.tasks.find((x) => x.id === id);
    if (!t) throw new OpError(`Tâche introuvable (${id})`, "NOT_FOUND");
    return t;
  };
  switch (op.op) {
    case "task.create": {
      const { id, parentId, order, num, ...fields } = op.task;
      if (snap.tasks.some((t) => t.id === id)) throw new OpError("Identifiant de tâche déjà utilisé");
      if (parentId) find(parentId);
      const n = num && !snap.tasks.some((t) => t.num === num) ? num : Math.max(snap.project.nextTaskNum, ...snap.tasks.map((t) => t.num + 1));
      snap.project.nextTaskNum = Math.max(snap.project.nextTaskNum, n + 1);
      snap.tasks.push({
        ...DEFAULT_TASK_FIELDS,
        ...EMPTY_COMPUTED,
        ...sanitizePatch(fields),
        name: fields.name ?? "",
        id,
        num: n,
        parentId,
        order,
      });
      // Un parent qui devient récapitulatif perd ses affectations (comme MS Project).
      if (parentId) snap.assignments = snap.assignments.filter((a) => a.taskId !== parentId);
      return;
    }
    case "task.update": {
      const t = find(op.id);
      const patch = sanitizePatch(op.patch);
      if (patch.type === "FIXED_WORK") patch.effortDriven = true;
      if (patch.effortDriven === false && (patch.type ?? t.type) === "FIXED_WORK") {
        throw new OpError("Une tâche à travail fixe est obligatoirement pilotée par l'effort");
      }
      if (patch.isMilestone === true) patch.durationMin = 0;
      if (patch.durationMin !== undefined && patch.durationMin > 0 && patch.isMilestone === undefined && t.isMilestone) patch.isMilestone = false;
      Object.assign(t, patch);
      return;
    }
    case "task.work": {
      const t = find(op.id);
      const r = applyWorkEdit(workStateOf(snap, t), { kind: op.field, value: op.value });
      writeWorkState(snap, t, r.state, new Map());
      if (op.field === "duration") {
        t.durationEstimated = false;
        t.isMilestone = op.value === 0;
      }
      return;
    }
    case "task.move": {
      const t = find(op.id);
      if (op.parentId) {
        find(op.parentId);
        if (descendants(snap.tasks, op.id).has(op.parentId)) throw new OpError("Impossible de déplacer une tâche dans sa propre sous-arborescence");
        const anc = new Set<string>();
        let cur: string | null = op.parentId;
        while (cur) {
          anc.add(cur);
          cur = snap.tasks.find((x) => x.id === cur)?.parentId ?? null;
        }
        if (snap.dependencies.some((d) => (d.predecessorId === op.id && anc.has(d.successorId)) || (d.successorId === op.id && anc.has(d.predecessorId)))) {
          throw new OpError("Déplacement refusé : la tâche est liée à sa future tâche récapitulative");
        }
        snap.assignments = snap.assignments.filter((a) => a.taskId !== op.parentId);
      }
      t.parentId = op.parentId;
      t.order = op.order;
      return;
    }
    case "task.delete": {
      find(op.id);
      const gone = descendants(snap.tasks, op.id);
      snap.tasks = snap.tasks.filter((t) => !gone.has(t.id));
      snap.dependencies = snap.dependencies.filter((d) => !gone.has(d.predecessorId) && !gone.has(d.successorId));
      snap.assignments = snap.assignments.filter((a) => !gone.has(a.taskId));
      snap.mindmap = snap.mindmap.filter((m) => !gone.has(m.taskId));
      snap.taskLabels = snap.taskLabels.filter((l) => !gone.has(l.taskId));
      snap.purchases = snap.purchases.filter((p) => !p.taskId || !gone.has(p.taskId));
      snap.checklist = snap.checklist.filter((c) => !gone.has(c.taskId));
      return;
    }
    case "task.restore": {
      for (const t of op.tasks) {
        if (snap.tasks.some((x) => x.id === t.id)) throw new OpError("Restauration impossible : la tâche existe déjà");
        snap.tasks.push({ ...t });
        snap.project.nextTaskNum = Math.max(snap.project.nextTaskNum, t.num + 1);
      }
      const ids = new Set(snap.tasks.map((t) => t.id));
      for (const d of op.dependencies) if (ids.has(d.predecessorId) && ids.has(d.successorId) && !snap.dependencies.some((x) => x.id === d.id)) snap.dependencies.push({ ...d });
      for (const a of op.assignments) if (ids.has(a.taskId)) snap.assignments.push({ ...a });
      for (const m of op.mindmap) if (ids.has(m.taskId)) snap.mindmap.push({ ...m });
      for (const p of op.purchases ?? []) if ((!p.taskId || ids.has(p.taskId)) && !snap.purchases.some((x) => x.id === p.id)) snap.purchases.push({ ...p });
      for (const c of op.checklist ?? []) if (ids.has(c.taskId) && !snap.checklist.some((x) => x.id === c.id)) snap.checklist.push({ ...c });
      return;
    }
    case "check.create": {
      const { id, taskId } = op.item;
      if (snap.checklist.some((c) => c.id === id)) throw new OpError("Identifiant d'élément déjà utilisé");
      find(taskId);
      const text = String(op.item.text ?? "").trim().slice(0, 500);
      if (!text) throw new OpError("Le texte de l'élément est obligatoire");
      const order = Number.isFinite(op.item.order) ? op.item.order! : Math.max(0, ...snap.checklist.filter((c) => c.taskId === taskId).map((c) => c.order + 1));
      snap.checklist.push({ id, taskId, text, done: !!op.item.done, order });
      return;
    }
    case "check.update": {
      const c = snap.checklist.find((x) => x.id === op.id);
      if (!c) throw new OpError("Élément de checklist introuvable", "NOT_FOUND");
      if (op.patch.text !== undefined) {
        const text = String(op.patch.text).trim().slice(0, 500);
        if (!text) throw new OpError("Le texte de l'élément est obligatoire");
        c.text = text;
      }
      if (op.patch.done !== undefined) c.done = !!op.patch.done;
      if (op.patch.order !== undefined && Number.isFinite(op.patch.order)) c.order = op.patch.order;
      return;
    }
    case "check.delete": {
      snap.checklist = snap.checklist.filter((c) => c.id !== op.id);
      return;
    }
    case "project.start": {
      if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(op.startDate)) throw new OpError("Date de début du projet invalide");
      snap.project.startDate = op.startDate;
      return;
    }
    case "purchase.create": {
      const { id, ...fields } = op.purchase;
      if (snap.purchases.some((p) => p.id === id)) throw new OpError("Identifiant d'achat déjà utilisé");
      const clean = sanitizePurchase(fields);
      if (clean.taskId) find(clean.taskId);
      snap.purchases.push({ ...DEFAULT_PURCHASE, order: Math.max(0, ...snap.purchases.filter((p) => p.taskId === (clean.taskId ?? null)).map((p) => p.order + 1)), ...clean, id });
      return;
    }
    case "purchase.update": {
      const p = snap.purchases.find((x) => x.id === op.id);
      if (!p) throw new OpError("Achat introuvable", "NOT_FOUND");
      const clean = sanitizePurchase(op.patch);
      if (clean.taskId) find(clean.taskId);
      Object.assign(p, clean);
      return;
    }
    case "purchase.delete": {
      snap.purchases = snap.purchases.filter((p) => p.id !== op.id);
      return;
    }
    case "dep.create": {
      const { dep } = op;
      find(dep.predecessorId);
      find(dep.successorId);
      if (dep.predecessorId === dep.successorId) throw new OpError("Une tâche ne peut pas dépendre d'elle-même", "CYCLE");
      if (snap.dependencies.some((d) => d.predecessorId === dep.predecessorId && d.successorId === dep.successorId)) {
        throw new OpError("Ce lien existe déjà", "DUPLICATE");
      }
      const cycle = findCycle(snap.tasks.map(toEngineTask), snap.dependencies, dep);
      if (cycle) throw new OpError("Lien refusé : il crée une boucle de dépendances", "CYCLE");
      if (!["FS", "SS", "FF", "SF"].includes(dep.type)) throw new OpError("Type de lien invalide");
      snap.dependencies.push({ ...dep, lagMin: Math.round(dep.lagMin) });
      return;
    }
    case "dep.update": {
      const d = snap.dependencies.find((x) => x.id === op.id);
      if (!d) throw new OpError("Lien introuvable", "NOT_FOUND");
      if (op.patch.type) d.type = op.patch.type as DependencyType;
      if (op.patch.lagMin !== undefined) d.lagMin = Math.round(op.patch.lagMin);
      return;
    }
    case "dep.delete": {
      snap.dependencies = snap.dependencies.filter((d) => d.id !== op.id);
      return;
    }
    case "assign.set": {
      const t = find(op.taskId);
      if (snap.tasks.some((x) => x.parentId === t.id)) throw new OpError("On n'affecte pas de ressource à une tâche récapitulative");
      if (!snap.resources.some((r) => r.id === op.resourceId)) throw new OpError("Ressource introuvable", "NOT_FOUND");
      const existing = snap.assignments.find((a) => a.taskId === t.id && a.resourceId === op.resourceId);
      const r = existing
        ? applyWorkEdit(workStateOf(snap, t), { kind: "units", resourceId: op.resourceId, value: op.units })
        : applyWorkEdit(workStateOf(snap, t), { kind: "addAssignment", resourceId: op.resourceId, units: op.units });
      writeWorkState(snap, t, r.state, new Map(op.id ? [[op.resourceId, op.id]] : []));
      return;
    }
    case "assign.remove": {
      const t = find(op.taskId);
      const r = applyWorkEdit(workStateOf(snap, t), { kind: "removeAssignment", resourceId: op.resourceId });
      writeWorkState(snap, t, r.state, new Map());
      return;
    }
    case "assign.restore": {
      const t = find(op.taskId);
      t.durationMin = op.durationMin;
      t.workMin = op.workMin;
      snap.assignments = [...snap.assignments.filter((a) => a.taskId !== t.id), ...op.assignments.map((a) => ({ ...a }))];
      return;
    }
    case "mindmap.update": {
      find(op.taskId);
      const m = snap.mindmap.find((x) => x.taskId === op.taskId);
      if (m) Object.assign(m, op.patch);
      else snap.mindmap.push({ taskId: op.taskId, collapsed: false, color: null, icon: null, ...op.patch });
      return;
    }
    case "label.set": {
      find(op.taskId);
      const valid = new Set(snap.labels.map((l) => l.id));
      snap.taskLabels = [...snap.taskLabels.filter((l) => l.taskId !== op.taskId), ...op.labelIds.filter((id) => valid.has(id)).map((labelId) => ({ taskId: op.taskId, labelId }))];
      return;
    }
  }
}

export const DEFAULT_PURCHASE: PurchaseFields = { taskId: null, order: 0, name: "", amount: 0, date: null, reference: "", supplier: "", status: "PLANNED", notes: "", installments: [] };
const PURCHASE_STATUSES = new Set(["PLANNED", "ORDERED", "RECEIVED", "INVOICED", "CANCELLED"]);

function sanitizePurchase(patch: Partial<PurchaseFields>): Partial<PurchaseFields> {
  const out: Partial<PurchaseFields> = {};
  for (const [k, v] of Object.entries(patch)) {
    if (k in DEFAULT_PURCHASE && v !== undefined) (out as Record<string, unknown>)[k] = v;
  }
  if (out.amount !== undefined) {
    const n = Number(out.amount);
    if (!Number.isFinite(n)) throw new OpError("Montant invalide");
    out.amount = Math.round(n * 100) / 100;
  }
  if (out.date !== undefined && out.date !== null && !/^\d{4}-\d{2}-\d{2}$/.test(out.date)) throw new OpError("Date de dépense invalide (AAAA-MM-JJ)");
  if (out.status !== undefined && !PURCHASE_STATUSES.has(out.status)) throw new OpError("Statut d'achat invalide");
  for (const k of ["name", "reference", "supplier"] as const) if (out[k] !== undefined) out[k] = String(out[k]).slice(0, 300);
  if (out.notes !== undefined) out.notes = String(out.notes).slice(0, 5000);
  if (out.installments !== undefined) {
    if (!Array.isArray(out.installments) || out.installments.length > 36) throw new OpError("Tranches de facturation invalides (36 maximum)");
    out.installments = out.installments.map((i) => {
      const percent = Math.round(Number(i.percent) * 100) / 100;
      if (!Number.isFinite(percent) || percent < 0 || percent > 100) throw new OpError("Pourcentage de tranche invalide (0 à 100)");
      if (i.date !== null && i.date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(i.date)) throw new OpError("Date de tranche invalide (AAAA-MM-JJ)");
      return { id: String(i.id || newId()), label: String(i.label ?? "").slice(0, 120), percent, date: i.date ?? null, invoiced: !!i.invoiced };
    });
    const total = out.installments.reduce((s, i) => s + i.percent, 0);
    if (total > 100.005) throw new OpError(`Les tranches dépassent 100 % (${Math.round(total * 100) / 100} %)`);
  }
  return out;
}

export function cloneSnapshot(s: ProjectSnapshot): ProjectSnapshot {
  return {
    ...s,
    project: { ...s.project },
    tasks: s.tasks.map((t) => ({ ...t })),
    dependencies: s.dependencies.map((d) => ({ ...d })),
    assignments: s.assignments.map((a) => ({ ...a })),
    mindmap: s.mindmap.map((m) => ({ ...m })),
    taskLabels: s.taskLabels.map((l) => ({ ...l })),
    purchases: (s.purchases ?? []).map((p) => ({ ...p, installments: (p.installments ?? []).map((i) => ({ ...i })) })),
    checklist: (s.checklist ?? []).map((c) => ({ ...c })),
  };
}

/** Applique un lot d'opérations de manière atomique. Lève OpError si l'une échoue. */
export function applyOps(snap: ProjectSnapshot, ops: Op[]): ProjectSnapshot {
  const next = cloneSnapshot(snap);
  for (const op of ops) applyOne(next, op);
  return next;
}

/** Calcule les opérations inverses (annuler) d'un lot, à partir de l'état avant application. */
export function invertOps(before: ProjectSnapshot, ops: Op[]): Op[] {
  const inv: Op[] = [];
  let cur = cloneSnapshot(before);
  for (const op of ops) {
    const t = (id: string) => cur.tasks.find((x) => x.id === id);
    switch (op.op) {
      case "task.create":
        inv.unshift({ op: "task.delete", id: op.task.id });
        if (op.task.parentId && cur.assignments.some((a) => a.taskId === op.task.parentId)) {
          inv.unshift(restoreAssignments(cur, op.task.parentId));
        }
        break;
      case "task.update": {
        const old = t(op.id);
        if (old) {
          const patch: Partial<TaskFields> = {};
          for (const k of Object.keys(op.patch) as (keyof TaskFields)[]) (patch as Record<string, unknown>)[k] = old[k];
          if ("isMilestone" in op.patch || "durationMin" in op.patch) {
            patch.isMilestone = old.isMilestone;
            patch.durationMin = old.durationMin;
          }
          inv.unshift({ op: "task.update", id: op.id, patch });
        }
        break;
      }
      case "task.move": {
        const old = t(op.id);
        if (old) {
          inv.unshift({ op: "task.move", id: op.id, parentId: old.parentId, order: old.order });
          if (op.parentId) inv.unshift(restoreAssignments(cur, op.parentId));
        }
        break;
      }
      case "task.delete": {
        const gone = descendants(cur.tasks, op.id);
        inv.unshift({
          op: "task.restore",
          tasks: cur.tasks.filter((x) => gone.has(x.id)),
          dependencies: cur.dependencies.filter((d) => gone.has(d.predecessorId) || gone.has(d.successorId)),
          assignments: cur.assignments.filter((a) => gone.has(a.taskId)),
          mindmap: cur.mindmap.filter((m) => gone.has(m.taskId)),
          purchases: cur.purchases.filter((p) => p.taskId !== null && gone.has(p.taskId)),
          checklist: (cur.checklist ?? []).filter((c) => gone.has(c.taskId)),
        });
        break;
      }
      case "task.restore":
        for (const x of op.tasks.filter((x) => !op.tasks.some((y) => y.id === x.parentId))) inv.unshift({ op: "task.delete", id: x.id });
        break;
      case "task.work":
      case "assign.set":
      case "assign.remove":
      case "assign.restore": {
        const id = op.op === "task.work" ? op.id : op.taskId;
        inv.unshift(restoreAssignments(cur, id));
        if (op.op === "task.work") {
          const old = t(id);
          if (old) inv.unshift({ op: "task.update", id, patch: { durationEstimated: old.durationEstimated, isMilestone: old.isMilestone } });
        }
        break;
      }
      case "dep.create":
        inv.unshift({ op: "dep.delete", id: op.dep.id });
        break;
      case "dep.update": {
        const d = cur.dependencies.find((x) => x.id === op.id);
        if (d) inv.unshift({ op: "dep.update", id: op.id, patch: { type: d.type, lagMin: d.lagMin } });
        break;
      }
      case "dep.delete": {
        const d = cur.dependencies.find((x) => x.id === op.id);
        if (d) inv.unshift({ op: "dep.create", dep: { ...d } });
        break;
      }
      case "mindmap.update": {
        const m = cur.mindmap.find((x) => x.taskId === op.taskId) ?? { taskId: op.taskId, collapsed: false, color: null, icon: null };
        const patch: Partial<Omit<MindMapDTO, "taskId">> = {};
        for (const k of Object.keys(op.patch) as (keyof Omit<MindMapDTO, "taskId">)[]) (patch as Record<string, unknown>)[k] = m[k];
        inv.unshift({ op: "mindmap.update", taskId: op.taskId, patch });
        break;
      }
      case "check.create":
        inv.unshift({ op: "check.delete", id: op.item.id });
        break;
      case "project.start":
        inv.unshift({ op: "project.start", startDate: cur.project.startDate });
        break;
      case "check.update": {
        const c = (cur.checklist ?? []).find((x) => x.id === op.id);
        if (c) {
          const patch: Partial<Pick<ChecklistItemDTO, "text" | "done" | "order">> = {};
          for (const k of Object.keys(op.patch) as ("text" | "done" | "order")[]) (patch as Record<string, unknown>)[k] = c[k];
          inv.unshift({ op: "check.update", id: op.id, patch });
        }
        break;
      }
      case "check.delete": {
        const c = (cur.checklist ?? []).find((x) => x.id === op.id);
        if (c) inv.unshift({ op: "check.create", item: { ...c } });
        break;
      }
      case "purchase.create":
        inv.unshift({ op: "purchase.delete", id: op.purchase.id });
        break;
      case "purchase.update": {
        const p = cur.purchases.find((x) => x.id === op.id);
        if (p) {
          const patch: Partial<PurchaseFields> = {};
          for (const k of Object.keys(op.patch) as (keyof PurchaseFields)[]) (patch as Record<string, unknown>)[k] = p[k];
          inv.unshift({ op: "purchase.update", id: op.id, patch });
        }
        break;
      }
      case "purchase.delete": {
        const p = cur.purchases.find((x) => x.id === op.id);
        if (p) inv.unshift({ op: "purchase.create", purchase: { ...p } });
        break;
      }
      case "label.set":
        inv.unshift({ op: "label.set", taskId: op.taskId, labelIds: cur.taskLabels.filter((l) => l.taskId === op.taskId).map((l) => l.labelId) });
        break;
    }
    cur = applyOps(cur, [op]);
  }
  return inv;
}

function restoreAssignments(snap: ProjectSnapshot, taskId: string): Op {
  const t = snap.tasks.find((x) => x.id === taskId)!;
  return {
    op: "assign.restore",
    taskId,
    durationMin: t.durationMin,
    workMin: t.workMin,
    assignments: snap.assignments.filter((a) => a.taskId === taskId).map((a) => ({ ...a })),
  };
}
