import { asc, desc, eq, inArray } from "drizzle-orm";
import { redirect } from "next/navigation";
import { db, schema } from "@/db";
import { AdminPanel } from "@/components/admin/admin-panel";
import { requireUser } from "@/server/auth";

export const metadata = { title: "Administration" };

export default async function AdminPage() {
  const user = await requireUser();
  if (user.role !== "ADMIN") redirect("/");
  const [users, clients, calendars, logs] = await Promise.all([
    db
      .select({ id: schema.users.id, email: schema.users.email, name: schema.users.name, role: schema.users.role, active: schema.users.active, clientId: schema.users.clientId, lastLoginAt: schema.users.lastLoginAt, resourceId: schema.resources.id })
      .from(schema.users)
      .leftJoin(schema.resources, eq(schema.resources.userId, schema.users.id))
      .where(eq(schema.users.orgId, user.orgId))
      .orderBy(asc(schema.users.name)),
    db.select({ id: schema.clients.id, name: schema.clients.name }).from(schema.clients).where(eq(schema.clients.orgId, user.orgId)),
    db.select().from(schema.calendars).where(eq(schema.calendars.orgId, user.orgId)),
    db
      .select({ id: schema.activityLogs.id, action: schema.activityLogs.action, entity: schema.activityLogs.entity, createdAt: schema.activityLogs.createdAt, userName: schema.users.name, projectCode: schema.projects.code })
      .from(schema.activityLogs)
      .leftJoin(schema.users, eq(schema.users.id, schema.activityLogs.userId))
      .leftJoin(schema.projects, eq(schema.projects.id, schema.activityLogs.projectId))
      .where(eq(schema.activityLogs.orgId, user.orgId))
      .orderBy(desc(schema.activityLogs.createdAt))
      .limit(100),
  ]);
  const ex = calendars.length ? await db.select().from(schema.calendarExceptions).where(inArray(schema.calendarExceptions.calendarId, calendars.map((c) => c.id))).orderBy(asc(schema.calendarExceptions.start)) : [];
  return (
    <AdminPanel
      me={user.id}
      users={users.map((u) => ({ ...u, lastLoginAt: u.lastLoginAt?.toISOString() ?? null }))}
      clients={clients}
      calendars={calendars.map((c) => ({ id: c.id, name: c.name, isDefault: c.isDefault, baseId: c.baseId, exceptions: ex.filter((e) => e.calendarId === c.id).map((e) => ({ id: e.id, name: e.name, start: e.start, end: e.end, working: e.working })) }))}
      logs={logs.map((l) => ({ ...l, createdAt: l.createdAt.toISOString() }))}
    />
  );
}
