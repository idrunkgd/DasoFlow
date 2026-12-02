import { asc, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { db, schema } from "@/db";
import { ResourcePool } from "@/components/resources/resource-pool";
import { requireUser } from "@/server/auth";
import { globalLoad } from "@/server/global-load";

export const metadata = { title: "Ressources" };

export default async function ResourcesPage() {
  const user = await requireUser();
  if (user.role === "EXTERNAL") redirect("/");
  const [resources, calendars, users, load] = await Promise.all([
    db.select().from(schema.resources).where(eq(schema.resources.orgId, user.orgId)).orderBy(asc(schema.resources.name)),
    db.select({ id: schema.calendars.id, name: schema.calendars.name }).from(schema.calendars).where(eq(schema.calendars.orgId, user.orgId)),
    db.select({ id: schema.users.id, name: schema.users.name }).from(schema.users).where(eq(schema.users.orgId, user.orgId)),
    globalLoad(user),
  ]);
  const showCost = ["ADMIN", "PM"].includes(user.role);
  return (
    <ResourcePool
      canEdit={user.role === "ADMIN"}
      resources={resources.map((r) => ({
        id: r.id,
        name: r.name,
        initials: r.initials,
        type: r.type,
        jobTitle: r.jobTitle,
        department: r.department,
        skills: r.skills,
        maxUnits: r.maxUnits,
        costPerHour: showCost && r.costPerHour !== null ? Number(r.costPerHour) : null,
        calendarId: r.calendarId,
        userId: r.userId,
        color: r.color,
        active: r.active,
      }))}
      calendars={calendars}
      users={users}
      load={load}
    />
  );
}
