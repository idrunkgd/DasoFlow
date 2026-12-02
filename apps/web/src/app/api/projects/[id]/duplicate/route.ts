import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db, schema } from "@/db";
import { handle } from "@/server/api";
import { assertSameOrigin, AuthError, requireUser } from "@/server/auth";
import { projectAccess } from "@/server/permissions";
import { createProject } from "@/server/project-service";
import { commitOps, loadSnapshot } from "@/server/project-store";
import { newId, type Op } from "@/lib/ops";

const Body = z.object({
  code: z.string().trim().min(1).max(24),
  name: z.string().trim().min(1).max(200),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  asTemplate: z.boolean().default(false),
  keepAssignments: z.boolean().default(true),
});

/** Duplique un projet (ou crée un projet depuis un modèle) : structure, durées, liens, affectations. Avancement remis à zéro. */
export const POST = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  await assertSameOrigin();
  const { id } = await params;
  const user = await requireUser();
  await projectAccess(user, id);
  if (!["ADMIN", "PM"].includes(user.role)) throw new AuthError(403, "Droits insuffisants");
  const body = Body.parse(await req.json());
  const [dup] = await db.select({ id: schema.projects.id }).from(schema.projects).where(and(eq(schema.projects.orgId, user.orgId), eq(schema.projects.code, body.code)));
  if (dup) return NextResponse.json({ error: "Ce code projet existe déjà" }, { status: 409 });
  const src = await loadSnapshot(id);
  const p = await createProject({
    orgId: user.orgId,
    userId: user.id,
    code: body.code,
    name: body.name,
    description: src.project.description,
    clientId: src.project.clientId,
    startDate: `${body.startDate}T08:00`,
    color: src.project.color,
    budget: src.project.budget,
    purchaseBudget: src.project.purchaseBudget,
    structure: src.project.structure,
  });
  if (body.asTemplate) await db.update(schema.projects).set({ isTemplate: true }).where(eq(schema.projects.id, p.id));
  const map = new Map(src.tasks.map((t) => [t.id, newId()]));
  const ops: Op[] = src.tasks.map((t) => ({
    op: "task.create",
    task: {
      id: map.get(t.id)!,
      num: t.num,
      parentId: t.parentId ? map.get(t.parentId)! : null,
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
      priority: t.priority,
    },
  }));
  if (body.keepAssignments) {
    // Affectations reproduites telles quelles (unités et travail) pour conserver les durées.
    const leafIds = new Set(src.tasks.filter((t) => !t.isSummary).map((t) => t.id));
    const byTask = new Map<string, typeof src.assignments>();
    for (const a of src.assignments) if (leafIds.has(a.taskId)) byTask.set(a.taskId, [...(byTask.get(a.taskId) ?? []), a]);
    for (const [tid, list] of byTask) {
      const t = src.tasks.find((x) => x.id === tid)!;
      ops.push({ op: "assign.restore", taskId: map.get(tid)!, durationMin: t.durationMin, workMin: t.workMin, assignments: list.map((a) => ({ ...a, id: newId(), taskId: map.get(tid)!, actualWorkMin: 0 })) });
    }
  }
  for (const d of src.dependencies) ops.push({ op: "dep.create", dep: { ...d, id: newId(), predecessorId: map.get(d.predecessorId)!, successorId: map.get(d.successorId)! } });
  // Achats : repris comme prévisions (montant, fournisseur, libellé), sans date, référence ni statut.
  for (const pu of src.purchases) {
    if (pu.taskId && !map.has(pu.taskId)) continue;
    ops.push({ op: "purchase.create", purchase: { id: newId(), taskId: pu.taskId ? map.get(pu.taskId)! : null, order: pu.order, name: pu.name, amount: pu.amount, supplier: pu.supplier, notes: pu.notes } });
  }
  for (const m of src.mindmap) if (map.has(m.taskId)) ops.push({ op: "mindmap.update", taskId: map.get(m.taskId)!, patch: { collapsed: m.collapsed, color: m.color, icon: m.icon } });
  if (ops.length) await commitOps({ projectId: p.id, userId: user.id, orgId: user.orgId, ops });
  return NextResponse.json({ id: p.id }, { status: 201 });
});
