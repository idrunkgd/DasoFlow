import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db, schema } from "@/db";
import { handle } from "@/server/api";
import { assertSameOrigin, AuthError, requireUser, type SessionUser } from "@/server/auth";
import { emitProjectChange } from "@/server/events";
import { commitOps } from "@/server/project-store";
import type { Op } from "@/lib/ops";

async function requireManager() {
  const user = await requireUser();
  if (!["ADMIN", "PM"].includes(user.role)) throw new AuthError(403, "Seuls les administrateurs et chefs de projet gèrent le pool de ressources");
  return user;
}

/** Affectations de la ressource, regroupées par projet. */
async function usage(user: SessionUser, id: string) {
  const [res] = await db
    .select({ id: schema.resources.id, name: schema.resources.name })
    .from(schema.resources)
    .where(and(eq(schema.resources.id, id), eq(schema.resources.orgId, user.orgId)));
  if (!res) return null;
  const rows = await db
    .select({
      taskId: schema.resourceAssignments.taskId,
      actualWorkMin: schema.resourceAssignments.actualWorkMin,
      projectId: schema.tasks.projectId,
      projectName: schema.projects.name,
      projectCode: schema.projects.code,
    })
    .from(schema.resourceAssignments)
    .innerJoin(schema.tasks, eq(schema.tasks.id, schema.resourceAssignments.taskId))
    .innerJoin(schema.projects, eq(schema.projects.id, schema.tasks.projectId))
    .where(eq(schema.resourceAssignments.resourceId, id));
  const projects = new Map<string, { id: string; name: string; code: string; taskIds: string[] }>();
  let actualWorkMin = 0;
  for (const r of rows) {
    actualWorkMin += r.actualWorkMin;
    const p = projects.get(r.projectId) ?? { id: r.projectId, name: r.projectName, code: r.projectCode, taskIds: [] };
    p.taskIds.push(r.taskId);
    projects.set(r.projectId, p);
  }
  return { resource: res, projects: [...projects.values()], tasks: rows.length, actualWorkMin };
}

/** Aperçu avant suppression : tâches et projets concernés. */
export const GET = handle(async (_req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params;
  const user = await requireManager();
  const u = await usage(user, id);
  if (!u) return NextResponse.json({ error: "Ressource introuvable" }, { status: 404 });
  return NextResponse.json({
    tasks: u.tasks,
    actualWorkMin: u.actualWorkMin,
    projects: u.projects.map((p) => ({ id: p.id, name: p.name, code: p.code, tasks: p.taskIds.length })),
  });
});

/**
 * Supprime la ressource. Ses affectations sont d'abord retirées projet par projet via le moteur
 * (recalcul du planning, versionnement, synchronisation temps réel), puis la ressource est effacée.
 */
export const DELETE = handle(async (_req: Request, { params }: { params: Promise<{ id: string }> }) => {
  await assertSameOrigin();
  const { id } = await params;
  const user = await requireManager();
  const u = await usage(user, id);
  if (!u) return NextResponse.json({ error: "Ressource introuvable" }, { status: 404 });
  for (const p of u.projects) {
    const ops: Op[] = [...new Set(p.taskIds)].map((taskId) => ({ op: "assign.remove", taskId, resourceId: id }));
    const r = await commitOps({ projectId: p.id, userId: user.id, orgId: user.orgId, ops });
    emitProjectChange({ projectId: p.id, version: r.version, userId: user.id, clientId: "server" });
  }
  await db.delete(schema.resources).where(and(eq(schema.resources.id, id), eq(schema.resources.orgId, user.orgId)));
  return NextResponse.json({ ok: true, removedAssignments: u.tasks });
});
