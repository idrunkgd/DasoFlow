import "server-only";
import { and, eq, inArray, lt, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { SessionUser } from "./auth";
import { fromDbWall } from "./project-store";
import { listProjects } from "./queries";

export interface MyTask {
  id: string;
  projectId: string;
  projectCode: string;
  projectName: string;
  wbs: string;
  name: string;
  start: string | null;
  finish: string | null;
  percentComplete: number;
  critical: boolean;
  statusName: string | null;
  statusColor: string | null;
  units: number;
}

/** Tâches affectées à la ressource liée à l'utilisateur, dans les projets qui lui sont accessibles. */
export async function myTasks(user: SessionUser, opts: { includeDone?: boolean } = {}): Promise<MyTask[]> {
  const [res] = await db.select({ id: schema.resources.id }).from(schema.resources).where(eq(schema.resources.userId, user.id));
  if (!res) return [];
  const projects = await listProjects(user);
  if (!projects.length) return [];
  const t = schema.tasks;
  const conds = [eq(schema.resourceAssignments.resourceId, res.id), inArray(t.projectId, projects.map((p) => p.id))];
  if (!opts.includeDone) conds.push(lt(t.percentComplete, 100));
  const rows = await db
    .select({
      id: t.id,
      projectId: t.projectId,
      projectCode: schema.projects.code,
      projectName: schema.projects.name,
      wbs: t.wbs,
      name: t.name,
      start: t.start,
      finish: t.finish,
      percentComplete: t.percentComplete,
      critical: t.critical,
      statusName: schema.workflowStatuses.name,
      statusColor: schema.workflowStatuses.color,
      units: schema.resourceAssignments.units,
    })
    .from(schema.resourceAssignments)
    .innerJoin(t, eq(t.id, schema.resourceAssignments.taskId))
    .innerJoin(schema.projects, eq(schema.projects.id, t.projectId))
    .leftJoin(schema.workflowStatuses, eq(schema.workflowStatuses.id, t.statusId))
    .where(and(...conds))
    .orderBy(sql`${t.start} asc nulls last`);
  return rows.map((r) => ({ ...r, start: fromDbWall(r.start), finish: fromDbWall(r.finish) }));
}
