import "server-only";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db, schema, type Tx } from "@/db";
import { DEFAULT_STRUCTURE, EMPTY_COMPUTED, type ChecklistItemDTO, type ProjectSnapshot, type ProjectStructure, type PurchaseDTO, type TaskDTO, type WallDate } from "@/lib/model";
import { applyOps, type Op } from "@/lib/ops";
import { syncProjectStartOps } from "@/lib/project-start";
import { syncStatusOps } from "@/lib/status-sync";
import { recompute } from "@/lib/schedule";

/** "2026-03-02 08:00:00" → "2026-03-02T08:00" */
export const fromDbWall = (v: string | null): WallDate | null => (v ? v.replace(" ", "T").slice(0, 16) : null);
/** "2026-03-02T08:00" → "2026-03-02 08:00:00" */
export const toDbWall = (v: WallDate | null): string | null => (v ? `${v.slice(0, 10)} ${v.slice(11, 16) || "00:00"}:00` : null);
const num = (v: string | null) => (v === null ? null : Number(v));

export function normalizeStructure(v: { levels?: unknown; taskLevel?: unknown } | null | undefined): ProjectStructure {
  const levels = Array.isArray(v?.levels) ? v!.levels.map((x) => String(x).trim()).filter(Boolean).slice(0, 10) : [];
  const out = levels.length ? levels : DEFAULT_STRUCTURE.levels;
  const tl = Number(v?.taskLevel);
  return { levels: out, taskLevel: Number.isInteger(tl) && tl >= 1 && tl <= 10 ? tl : Math.min(DEFAULT_STRUCTURE.taskLevel, out.length) };
}

type DbLike = typeof db | Tx;

export async function loadSnapshot(projectId: string, conn: DbLike = db): Promise<ProjectSnapshot> {
  const [p] = await conn
    .select({ project: schema.projects, clientName: schema.clients.name })
    .from(schema.projects)
    .leftJoin(schema.clients, eq(schema.clients.id, schema.projects.clientId))
    .where(eq(schema.projects.id, projectId))
    .limit(1);
  if (!p) throw new Error("Projet introuvable");
  const pr = p.project;

  // Requêtes séquentielles : une transaction n'utilise qu'une connexion.
  const taskRows = await conn.select().from(schema.tasks).where(eq(schema.tasks.projectId, projectId)).orderBy(asc(schema.tasks.order));
  const deps = await conn.select().from(schema.taskDependencies).where(eq(schema.taskDependencies.projectId, projectId));
  const labels = await conn.select().from(schema.labels).where(eq(schema.labels.projectId, projectId));
  const statuses = await conn.select().from(schema.workflowStatuses).where(eq(schema.workflowStatuses.projectId, projectId)).orderBy(asc(schema.workflowStatuses.order));
  const mindmap = await conn.select().from(schema.mindmapNodes).where(eq(schema.mindmapNodes.projectId, projectId));
  const purchaseRows = await conn.select().from(schema.purchases).where(eq(schema.purchases.projectId, projectId)).orderBy(asc(schema.purchases.order), asc(schema.purchases.createdAt));
  const checkRows = await conn
    .select({ id: schema.checklistItems.id, taskId: schema.checklistItems.taskId, text: schema.checklistItems.text, done: schema.checklistItems.done, order: schema.checklistItems.order })
    .from(schema.checklistItems)
    .innerJoin(schema.tasks, eq(schema.tasks.id, schema.checklistItems.taskId))
    .where(eq(schema.tasks.projectId, projectId))
    .orderBy(asc(schema.checklistItems.order));
  const members = await conn
      .select({ userId: schema.users.id, name: schema.users.name, email: schema.users.email, role: schema.projectMembers.role })
      .from(schema.projectMembers)
      .innerJoin(schema.users, eq(schema.users.id, schema.projectMembers.userId))
      .where(eq(schema.projectMembers.projectId, projectId));
  const taskIds = taskRows.map((t) => t.id);
  const assignments = taskIds.length ? await conn.select().from(schema.resourceAssignments).where(inArray(schema.resourceAssignments.taskId, taskIds)) : [];
  const taskLabels = taskIds.length ? await conn.select().from(schema.taskLabels).where(inArray(schema.taskLabels.taskId, taskIds)) : [];
  const resources = await conn.select().from(schema.resources).where(eq(schema.resources.orgId, pr.orgId));
  const calendars = await conn.select().from(schema.calendars).where(eq(schema.calendars.orgId, pr.orgId));
  const exceptions = calendars.length
    ? await conn.select().from(schema.calendarExceptions).where(inArray(schema.calendarExceptions.calendarId, calendars.map((c) => c.id)))
    : [];

  const tasks: TaskDTO[] = taskRows.map((t) => ({
    ...EMPTY_COMPUTED,
    id: t.id,
    num: t.num,
    parentId: t.parentId,
    order: t.order,
    name: t.name,
    description: t.description,
    notes: t.notes,
    mode: t.mode,
    type: t.type,
    effortDriven: t.effortDriven,
    isMilestone: t.isMilestone,
    durationMin: t.durationMin,
    durationEstimated: t.durationEstimated,
    workMin: t.workMin,
    constraintType: t.constraintType,
    constraintDate: fromDbWall(t.constraintDate),
    deadline: fromDbWall(t.deadline),
    calendarId: t.calendarId,
    manualStart: fromDbWall(t.manualStart),
    manualFinish: fromDbWall(t.manualFinish),
    actualStart: fromDbWall(t.actualStart),
    actualFinish: fromDbWall(t.actualFinish),
    percentComplete: t.percentComplete,
    statusId: t.statusId,
    priority: t.priority,
    fixedCost: Number(t.fixedCost),
    blockers: t.blockers,
  }));

  const snap: ProjectSnapshot = {
    project: {
      id: pr.id,
      code: pr.code,
      name: pr.name,
      description: pr.description,
      clientId: pr.clientId,
      clientName: p.clientName,
      managerId: pr.managerId,
      startDate: fromDbWall(pr.startDate)!,
      statusDate: fromDbWall(pr.statusDate),
      priority: pr.priority,
      status: pr.status,
      calendarId: pr.calendarId,
      color: pr.color,
      budget: num(pr.budget),
      purchaseBudget: num(pr.purchaseBudget),
      structure: normalizeStructure(pr.structure),
      currency: pr.currency,
      archived: pr.archived,
      isTemplate: pr.isTemplate,
      nextTaskNum: pr.nextTaskNum,
      version: pr.version,
    },
    tasks,
    dependencies: deps.map((d) => ({ id: d.id, predecessorId: d.predecessorId, successorId: d.successorId, type: d.type, lagMin: d.lagMin })),
    assignments: assignments.map((a) => ({ id: a.id, taskId: a.taskId, resourceId: a.resourceId, units: a.units, workMin: a.workMin, actualWorkMin: a.actualWorkMin })),
    resources: resources.map((r) => ({
      id: r.id,
      name: r.name,
      initials: r.initials,
      type: r.type,
      jobTitle: r.jobTitle,
      department: r.department,
      skills: r.skills,
      calendarId: r.calendarId,
      maxUnits: r.maxUnits,
      costPerHour: num(r.costPerHour),
      color: r.color,
      active: r.active,
    })),
    calendars: calendars
      .filter((c) => c.projectId === null || c.projectId === projectId)
      .map((c) => ({
        id: c.id,
        name: c.name,
        projectId: c.projectId,
        baseId: c.baseId,
        week: c.week ?? null,
        minutesPerDay: c.minutesPerDay,
        minutesPerWeek: c.minutesPerWeek,
        daysPerMonth: c.daysPerMonth,
        isDefault: c.isDefault,
        exceptions: exceptions
          .filter((e) => e.calendarId === c.id)
          .map((e) => ({ id: e.id, name: e.name, start: e.start, end: e.end, working: e.working, intervals: e.intervals ?? null })),
      })),
    statuses: statuses.map((s) => ({ id: s.id, name: s.name, category: s.category, color: s.color, order: s.order })),
    labels: labels.map((l) => ({ id: l.id, name: l.name, color: l.color })),
    taskLabels: taskLabels.map((l) => ({ taskId: l.taskId, labelId: l.labelId })),
    mindmap: mindmap.map((m) => ({ taskId: m.taskId, collapsed: m.collapsed, color: m.color, icon: m.icon })),
    purchases: purchaseRows.map(purchaseFromRow),
    checklist: checkRows,
    members,
    scheduleConflicts: [],
    projectFinish: null,
  };
  return recompute(snap);
}

export function purchaseFromRow(p: typeof schema.purchases.$inferSelect): PurchaseDTO {
  return {
    id: p.id,
    taskId: p.taskId,
    order: p.order,
    name: p.name,
    amount: Number(p.amount),
    date: p.date,
    reference: p.reference,
    supplier: p.supplier,
    status: p.status,
    notes: p.notes,
    installments: p.installments ?? [],
  };
}

const purchaseRow = (projectId: string, p: PurchaseDTO) => ({
  id: p.id,
  projectId,
  taskId: p.taskId,
  order: p.order,
  name: p.name,
  amount: p.amount.toFixed(2),
  date: p.date,
  reference: p.reference,
  supplier: p.supplier,
  status: p.status,
  notes: p.notes,
  installments: p.installments ?? [],
});

function taskRow(projectId: string, t: TaskDTO) {
  return {
    id: t.id,
    projectId,
    num: t.num,
    parentId: t.parentId,
    order: t.order,
    name: t.name,
    description: t.description,
    notes: t.notes,
    mode: t.mode,
    type: t.type,
    effortDriven: t.effortDriven,
    isMilestone: t.isMilestone,
    durationMin: t.durationMin,
    durationEstimated: t.durationEstimated,
    workMin: t.workMin,
    constraintType: t.constraintType,
    constraintDate: toDbWall(t.constraintDate),
    deadline: toDbWall(t.deadline),
    calendarId: t.calendarId,
    manualStart: toDbWall(t.manualStart),
    manualFinish: toDbWall(t.manualFinish),
    actualStart: toDbWall(t.actualStart),
    actualFinish: toDbWall(t.actualFinish),
    percentComplete: t.percentComplete,
    statusId: t.statusId,
    priority: t.priority,
    fixedCost: String(t.fixedCost),
    blockers: t.blockers,
    wbs: t.wbs,
    start: toDbWall(t.start),
    finish: toDbWall(t.finish),
    lateStart: toDbWall(t.lateStart),
    lateFinish: toDbWall(t.lateFinish),
    totalSlackMin: t.totalSlackMin,
    freeSlackMin: t.freeSlackMin,
    critical: t.critical,
    updatedAt: new Date(),
  };
}

const chunk = <T,>(arr: T[], n: number) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));

/** Persiste les différences entre deux instantanés (même projet) dans la transaction. */
export async function persistDiff(tx: Tx, before: ProjectSnapshot, after: ProjectSnapshot) {
  const pid = after.project.id;
  const beforeTasks = new Map(before.tasks.map((t) => [t.id, JSON.stringify(taskRow(pid, { ...t }))]));
  const afterIds = new Set(after.tasks.map((t) => t.id));

  const removed = before.tasks.filter((t) => !afterIds.has(t.id)).map((t) => t.id);
  if (removed.length) await tx.delete(schema.tasks).where(inArray(schema.tasks.id, removed));

  const changed = after.tasks.filter((t) => {
    const prev = beforeTasks.get(t.id);
    if (!prev) return true;
    const { updatedAt: _u1, ...a } = JSON.parse(prev) as Record<string, unknown>;
    const { updatedAt: _u2, ...b } = JSON.parse(JSON.stringify(taskRow(pid, t))) as Record<string, unknown>;
    return JSON.stringify(a) !== JSON.stringify(b);
  });
  // Parents d'abord (l'ordre de l'instantané est hiérarchique) pour la clé étrangère parent_id.
  for (const part of chunk(changed, 400)) {
    await tx
      .insert(schema.tasks)
      .values(part.map((t) => taskRow(pid, t)))
      .onConflictDoUpdate({
        target: schema.tasks.id,
        set: Object.fromEntries(
          Object.keys(taskRow(pid, part[0]!))
            .filter((k) => k !== "id" && k !== "projectId")
            .map((k) => {
              const col = (schema.tasks as unknown as Record<string, { name: string }>)[k]!;
              return [k, sql.raw(`excluded."${col.name}"`)];
            }),
        ),
      });
  }

  // Dépendances
  const depKey = (d: { id: string; predecessorId: string; successorId: string; type: string; lagMin: number }) => `${d.id}|${d.predecessorId}|${d.successorId}|${d.type}|${d.lagMin}`;
  const bDeps = new Set(before.dependencies.map(depKey));
  const aDeps = new Set(after.dependencies.map(depKey));
  const afterDepIds = new Set(after.dependencies.map((d) => d.id));
  const goneDeps = before.dependencies.filter((d) => !aDeps.has(depKey(d))).map((d) => d.id);
  if (goneDeps.length) await tx.delete(schema.taskDependencies).where(inArray(schema.taskDependencies.id, goneDeps));
  const newDeps = after.dependencies.filter((d) => !bDeps.has(depKey(d)) && afterDepIds.has(d.id));
  for (const part of chunk(newDeps, 500)) {
    await tx.insert(schema.taskDependencies).values(part.map((d) => ({ ...d, projectId: pid })));
  }

  // Affectations
  const asgKey = (a: { id: string; taskId: string; resourceId: string; units: number; workMin: number; actualWorkMin: number }) =>
    `${a.id}|${a.taskId}|${a.resourceId}|${a.units}|${a.workMin}|${a.actualWorkMin}`;
  const bA = new Set(before.assignments.map(asgKey));
  const aA = new Set(after.assignments.map(asgKey));
  const afterAsgIds = new Set(after.assignments.map((a) => a.id));
  const goneA = before.assignments.filter((a) => !aA.has(asgKey(a)) && afterIds.has(a.taskId)).map((a) => a.id);
  if (goneA.length) await tx.delete(schema.resourceAssignments).where(inArray(schema.resourceAssignments.id, goneA));
  const newA = after.assignments.filter((a) => !bA.has(asgKey(a)) && afterAsgIds.has(a.id));
  // Un couple (tâche, ressource) unique : on supprime d'abord les anciennes lignes du même couple.
  for (const a of newA) {
    await tx
      .delete(schema.resourceAssignments)
      .where(and(eq(schema.resourceAssignments.taskId, a.taskId), eq(schema.resourceAssignments.resourceId, a.resourceId)));
  }
  for (const part of chunk(newA, 500)) await tx.insert(schema.resourceAssignments).values(part);

  // Mind Map
  const mmKey = (m: { taskId: string; collapsed: boolean; color: string | null; icon: string | null }) => `${m.taskId}|${m.collapsed}|${m.color}|${m.icon}`;
  const bM = new Set(before.mindmap.map(mmKey));
  const changedMM = after.mindmap.filter((m) => !bM.has(mmKey(m)));
  for (const m of changedMM) {
    await tx
      .insert(schema.mindmapNodes)
      .values({ ...m, projectId: pid })
      .onConflictDoUpdate({ target: schema.mindmapNodes.taskId, set: { collapsed: m.collapsed, color: m.color, icon: m.icon } });
  }

  // Achats (les achats des tâches supprimées partent en cascade)
  const pKey = (p: PurchaseDTO) => JSON.stringify(purchaseRow(pid, p));
  const bP = new Map(before.purchases.map((p) => [p.id, pKey(p)]));
  const aPids = new Set(after.purchases.map((p) => p.id));
  const goneP = before.purchases.filter((p) => !aPids.has(p.id) && (!p.taskId || afterIds.has(p.taskId))).map((p) => p.id);
  if (goneP.length) await tx.delete(schema.purchases).where(inArray(schema.purchases.id, goneP));
  const upP = after.purchases.filter((p) => bP.get(p.id) !== pKey(p));
  for (const p of upP) {
    const row = purchaseRow(pid, p);
    const { id: _id, projectId: _pid, ...set } = row;
    await tx
      .insert(schema.purchases)
      .values(row)
      .onConflictDoUpdate({ target: schema.purchases.id, set: { ...set, updatedAt: new Date() } });
  }

  // Checklists (les éléments des tâches supprimées partent en cascade)
  const cKey = (c: ChecklistItemDTO) => `${c.taskId}|${c.text}|${c.done}|${c.order}`;
  const bC = new Map((before.checklist ?? []).map((c) => [c.id, cKey(c)]));
  const aCids = new Set((after.checklist ?? []).map((c) => c.id));
  const goneC = (before.checklist ?? []).filter((c) => !aCids.has(c.id) && afterIds.has(c.taskId)).map((c) => c.id);
  if (goneC.length) await tx.delete(schema.checklistItems).where(inArray(schema.checklistItems.id, goneC));
  for (const c of (after.checklist ?? []).filter((x) => bC.get(x.id) !== cKey(x))) {
    await tx
      .insert(schema.checklistItems)
      .values({ id: c.id, taskId: c.taskId, text: c.text, done: c.done, order: c.order })
      .onConflictDoUpdate({ target: schema.checklistItems.id, set: { text: c.text, done: c.done, order: c.order } });
  }

  // Étiquettes
  const tlKey = (l: { taskId: string; labelId: string }) => `${l.taskId}|${l.labelId}`;
  const bL = new Set(before.taskLabels.map(tlKey));
  const aL = new Set(after.taskLabels.map(tlKey));
  for (const l of before.taskLabels.filter((x) => !aL.has(tlKey(x)) && afterIds.has(x.taskId))) {
    await tx.delete(schema.taskLabels).where(and(eq(schema.taskLabels.taskId, l.taskId), eq(schema.taskLabels.labelId, l.labelId)));
  }
  const addL = after.taskLabels.filter((x) => !bL.has(tlKey(x)));
  if (addL.length) await tx.insert(schema.taskLabels).values(addL).onConflictDoNothing();

  return { changedTasks: changed.length, removedTasks: removed.length };
}

export interface CommitResult {
  snapshot: ProjectSnapshot;
  version: number;
  changedTasks: number;
}

/**
 * Applique un lot d'opérations : verrouille le projet, recharge l'état de référence,
 * applique les opérations (mêmes règles que le client), recalcule, persiste, journalise.
 */
export async function commitOps(args: { projectId: string; userId: string; orgId: string; ops: Op[] }): Promise<CommitResult> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT id FROM projects WHERE id = ${args.projectId} FOR UPDATE`);
    const before = await loadSnapshot(args.projectId, tx);
    // Mêmes compléments statut ↔ avancement que le client (idempotent si le client les a déjà ajoutés).
    const after = recompute(applyOps(before, syncProjectStartOps(before, syncStatusOps(before, args.ops))));
    const version = before.project.version + 1;
    after.project.version = version;
    const stats = await persistDiff(tx, before, after);
    await tx
      .update(schema.projects)
      .set({
        version,
        nextTaskNum: after.project.nextTaskNum,
        ...(after.project.startDate !== before.project.startDate ? { startDate: toDbWall(after.project.startDate)! } : {}),
        updatedAt: new Date(),
        scheduleMeta: { projectFinish: after.projectFinish, conflicts: after.scheduleConflicts.length },
      })
      .where(eq(schema.projects.id, args.projectId));
    if (args.ops.length) await tx.insert(schema.activityLogs).values(
      args.ops.slice(0, 200).map((op) => ({
        orgId: args.orgId,
        projectId: args.projectId,
        userId: args.userId,
        entity: op.op.split(".")[0]!,
        entityId: String(("id" in op ? op.id : "task" in op ? op.task.id : "dep" in op ? op.dep.id : "taskId" in op ? op.taskId : "") ?? ""),
        action: op.op,
        diff: op as unknown as Record<string, unknown>,
      })),
    );
    return { snapshot: after, version, changedTasks: stats.changedTasks };
  });
}
