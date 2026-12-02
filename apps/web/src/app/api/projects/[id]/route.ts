import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db, schema } from "@/db";
import { handle } from "@/server/api";
import { assertSameOrigin, requireUser } from "@/server/auth";
import { projectAccess, requireCap } from "@/server/permissions";
import { commitOps, loadSnapshot, toDbWall } from "@/server/project-store";

type Ctx = { params: Promise<{ id: string }> };

export const GET = handle(async (_req: Request, { params }: Ctx) => {
  const { id } = await params;
  const user = await requireUser();
  const access = await projectAccess(user, id);
  const snapshot = await loadSnapshot(id);
  // Clients externes : pas de coûts ni de données de ressources détaillées.
  if (access.role === "EXTERNAL") {
    snapshot.resources = snapshot.resources.map((r) => ({ ...r, costPerHour: null }));
    snapshot.project.budget = null;
    snapshot.project.purchaseBudget = null;
    snapshot.purchases = [];
    snapshot.tasks = snapshot.tasks.map((t) => ({ ...t, cost: 0, fixedCost: 0 }));
  }
  return NextResponse.json({ snapshot, role: access.role, capabilities: (["read", "track", "plan", "manage"] as const).filter((c) => access.can(c)) });
});

const Patch = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  code: z.string().trim().min(1).max(24).optional(),
  description: z.string().max(5000).optional(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/).optional(),
  statusDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  status: z.enum(["DRAFT", "ACTIVE", "ON_HOLD", "COMPLETED", "CANCELLED"]).optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  priority: z.number().int().min(0).max(1000).optional(),
  archived: z.boolean().optional(),
  isTemplate: z.boolean().optional(),
  budget: z.number().nonnegative().nullable().optional(),
  purchaseBudget: z.number().nonnegative().max(1e12).nullable().optional(),
  structure: z
    .object({ levels: z.array(z.string().trim().min(1).max(40)).min(1).max(10), taskLevel: z.number().int().min(1).max(10) })
    .refine((v) => v.taskLevel <= v.levels.length, { message: "Le niveau des tâches doit correspondre à un niveau nommé" })
    .nullable()
    .optional(),
  calendarId: z.string().uuid().optional(),
});

export const PATCH = handle(async (req: Request, { params }: Ctx) => {
  await assertSameOrigin();
  const { id } = await params;
  const user = await requireUser();
  const access = await projectAccess(user, id);
  requireCap(access, "manage");
  const body = Patch.parse(await req.json());
  const { startDate, statusDate, budget, purchaseBudget, ...rest } = body;
  await db
    .update(schema.projects)
    .set({
      ...rest,
      ...(startDate ? { startDate: toDbWall(startDate.length === 10 ? `${startDate}T08:00` : startDate)! } : {}),
      ...(statusDate !== undefined ? { statusDate: statusDate ? toDbWall(`${statusDate}T17:00`) : null } : {}),
      ...(budget !== undefined ? { budget: budget === null ? null : String(budget) } : {}),
      ...(purchaseBudget !== undefined ? { purchaseBudget: purchaseBudget === null ? null : purchaseBudget.toFixed(2) } : {}),
      updatedAt: new Date(),
    })
    .where(eq(schema.projects.id, id));
  // La date de début ou le calendrier peuvent déplacer tout le planning : recalcul complet.
  const r = await commitOps({ projectId: id, userId: user.id, orgId: user.orgId, ops: [] });
  return NextResponse.json({ snapshot: r.snapshot });
});
