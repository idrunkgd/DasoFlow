import "server-only";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { SessionUser } from "./auth";
import { fromDbWall } from "./project-store";

export interface ProjectListItem {
  id: string;
  code: string;
  name: string;
  clientName: string | null;
  managerName: string | null;
  status: string;
  priority: number;
  color: string;
  archived: boolean;
  isTemplate: boolean;
  favorite: boolean;
  startDate: string | null;
  finishDate: string | null;
  progress: number;
  taskCount: number;
  lateCount: number;
  criticalCount: number;
  budget: number | null;
  /** Version de l'image de couverture, nul si aucune image. */
  coverVersion: number | null;
}

/** Projets visibles par l'utilisateur (isolation des clients externes incluse). */
export async function listProjects(user: SessionUser, opts: { includeArchived?: boolean; templates?: boolean } = {}): Promise<ProjectListItem[]> {
  const p = schema.projects;
  const conds = [eq(p.orgId, user.orgId), eq(p.isTemplate, !!opts.templates)];
  if (!opts.includeArchived) conds.push(eq(p.archived, false));
  if (user.role !== "ADMIN" && user.role !== "PM") {
    const memberOf = db.select({ id: schema.projectMembers.projectId }).from(schema.projectMembers).where(eq(schema.projectMembers.userId, user.id));
    conds.push(or(inArray(p.id, memberOf), eq(p.managerId, user.id))!);
    if (user.role === "EXTERNAL") conds.push(user.clientId ? eq(p.clientId, user.clientId) : sql`false`);
  }
  const rows = await db
    .select({
      id: p.id,
      code: p.code,
      name: p.name,
      clientName: schema.clients.name,
      managerName: schema.users.name,
      status: p.status,
      priority: p.priority,
      color: p.color,
      archived: p.archived,
      isTemplate: p.isTemplate,
      startDate: p.startDate,
      budget: p.budget,
      coverMime: p.coverMime,
      coverVersion: p.coverVersion,
      favorite: sql<boolean>`exists(select 1 from project_favorites f where f.project_id = ${p.id} and f.user_id = ${user.id})`,
      finishDate: sql<string | null>`(select max(t.finish)::text from tasks t where t.project_id = ${p.id})`,
      taskCount: sql<number>`(select count(*)::int from tasks t where t.project_id = ${p.id} and not exists (select 1 from tasks c where c.parent_id = t.id))`,
      criticalCount: sql<number>`(select count(*)::int from tasks t where t.project_id = ${p.id} and t.critical and not exists (select 1 from tasks c where c.parent_id = t.id))`,
      lateCount: sql<number>`(select count(*)::int from tasks t where t.project_id = ${p.id} and t.finish < now()::timestamp and t.percent_complete < 100 and not exists (select 1 from tasks c where c.parent_id = t.id))`,
      progress: sql<number>`coalesce((select sum(t.percent_complete * t.duration_min) / nullif(sum(t.duration_min), 0) from tasks t where t.project_id = ${p.id} and not exists (select 1 from tasks c where c.parent_id = t.id)), 0)::float`,
    })
    .from(p)
    .leftJoin(schema.clients, eq(schema.clients.id, p.clientId))
    .leftJoin(schema.users, eq(schema.users.id, p.managerId))
    .where(and(...conds))
    .orderBy(p.code);
  return rows.map(({ coverMime, coverVersion, ...r }) => ({
    ...r,
    coverVersion: coverMime ? coverVersion : null,
    startDate: fromDbWall(r.startDate),
    finishDate: fromDbWall(r.finishDate),
    budget: r.budget === null ? null : Number(r.budget),
    progress: Math.round(r.progress),
  }));
}
