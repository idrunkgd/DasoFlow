import "server-only";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import type { StatusCategory } from "@/lib/model";
import { toDbWall } from "./project-store";

export const DEFAULT_STATUSES: { name: string; category: StatusCategory; color: string }[] = [
  { name: "À faire", category: "TODO", color: "#9394a6" },
  { name: "En cours", category: "IN_PROGRESS", color: "#3434E8" },
  { name: "En attente", category: "WAITING", color: "#F59E0B" },
  { name: "Bloquée", category: "BLOCKED", color: "#EF4444" },
  { name: "À valider", category: "REVIEW", color: "#8B5CF6" },
  { name: "Terminée", category: "DONE", color: "#10B981" },
  { name: "Annulée", category: "CANCELLED", color: "#6b6d80" },
];

export async function defaultCalendarId(orgId: string): Promise<string> {
  const [c] = await db
    .select({ id: schema.calendars.id })
    .from(schema.calendars)
    .where(and(eq(schema.calendars.orgId, orgId), eq(schema.calendars.isDefault, true)))
    .limit(1);
  if (!c) throw new Error("Aucun calendrier par défaut : lancez le seed");
  return c.id;
}

export async function createProject(args: {
  orgId: string;
  userId: string;
  code: string;
  name: string;
  description?: string;
  clientId?: string | null;
  startDate: string; // "YYYY-MM-DDTHH:mm"
  color?: string;
  priority?: number;
  budget?: number | null;
  purchaseBudget?: number | null;
  structure?: { levels: string[]; taskLevel: number } | null;
}) {
  const calendarId = await defaultCalendarId(args.orgId);
  return db.transaction(async (tx) => {
    const [p] = await tx
      .insert(schema.projects)
      .values({
        orgId: args.orgId,
        code: args.code,
        name: args.name,
        description: args.description ?? "",
        clientId: args.clientId ?? null,
        managerId: args.userId,
        startDate: toDbWall(args.startDate)!,
        calendarId,
        color: args.color ?? "#3434E8",
        priority: args.priority ?? 500,
        budget: args.budget === null || args.budget === undefined ? null : String(args.budget),
        purchaseBudget: args.purchaseBudget === null || args.purchaseBudget === undefined ? null : args.purchaseBudget.toFixed(2),
        structure: args.structure ?? null,
      })
      .returning();
    await tx.insert(schema.projectMembers).values({ projectId: p!.id, userId: args.userId, role: "PM" });
    await tx.insert(schema.workflowStatuses).values(DEFAULT_STATUSES.map((s, i) => ({ ...s, order: i, projectId: p!.id })));
    return p!;
  });
}
