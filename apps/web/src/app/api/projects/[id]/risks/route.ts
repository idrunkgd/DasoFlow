import { and, asc, eq, inArray } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db, schema } from "@/db";
import { handle } from "@/server/api";
import { assertSameOrigin, requireUser } from "@/server/auth";
import { projectAccess, requireCap } from "@/server/permissions";

type Ctx = { params: Promise<{ id: string }> };

export const GET = handle(async (_req: Request, { params }: Ctx) => {
  const { id } = await params;
  const user = await requireUser();
  await projectAccess(user, id);
  const risks = await db
    .select({ risk: schema.risks, ownerName: schema.users.name })
    .from(schema.risks)
    .leftJoin(schema.users, eq(schema.users.id, schema.risks.ownerId))
    .where(eq(schema.risks.projectId, id))
    .orderBy(asc(schema.risks.code));
  const links = risks.length ? await db.select().from(schema.riskTasks).where(inArray(schema.riskTasks.riskId, risks.map((r) => r.risk.id))) : [];
  return NextResponse.json({
    risks: risks.map((r) => ({ ...r.risk, ownerName: r.ownerName, taskIds: links.filter((l) => l.riskId === r.risk.id).map((l) => l.taskId) })),
  });
});

const RiskBody = z.object({
  id: z.string().uuid().optional(),
  code: z.string().trim().min(1).max(20),
  title: z.string().trim().min(1).max(300),
  description: z.string().max(5000).default(""),
  probability: z.number().int().min(1).max(5),
  impact: z.number().int().min(1).max(5),
  ownerId: z.string().uuid().nullable().optional(),
  mitigation: z.string().max(5000).default(""),
  reviewDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  status: z.enum(["OPEN", "MONITORING", "MITIGATED", "CLOSED"]).default("OPEN"),
  taskIds: z.array(z.string().uuid()).max(200).default([]),
});

export const POST = handle(async (req: Request, { params }: Ctx) => {
  await assertSameOrigin();
  const { id } = await params;
  const user = await requireUser();
  requireCap(await projectAccess(user, id), "plan");
  const { id: riskId, taskIds, ...body } = RiskBody.parse(await req.json());
  const valid = taskIds.length ? (await db.select({ id: schema.tasks.id }).from(schema.tasks).where(and(eq(schema.tasks.projectId, id), inArray(schema.tasks.id, taskIds)))).map((t) => t.id) : [];
  const saved = await db.transaction(async (tx) => {
    let rid = riskId;
    if (rid) {
      const r = await tx.update(schema.risks).set(body).where(and(eq(schema.risks.id, rid), eq(schema.risks.projectId, id))).returning();
      if (!r.length) throw new Error("Risque introuvable");
      await tx.delete(schema.riskTasks).where(eq(schema.riskTasks.riskId, rid));
    } else {
      rid = (await tx.insert(schema.risks).values({ ...body, projectId: id }).returning())[0]!.id;
    }
    if (valid.length) await tx.insert(schema.riskTasks).values(valid.map((taskId) => ({ riskId: rid!, taskId })));
    return rid;
  });
  return NextResponse.json({ id: saved });
});

export const DELETE = handle(async (req: Request, { params }: Ctx) => {
  await assertSameOrigin();
  const { id } = await params;
  const user = await requireUser();
  requireCap(await projectAccess(user, id), "plan");
  const riskId = new URL(req.url).searchParams.get("riskId") ?? "";
  await db.delete(schema.risks).where(and(eq(schema.risks.id, riskId), eq(schema.risks.projectId, id)));
  return NextResponse.json({ ok: true });
});
