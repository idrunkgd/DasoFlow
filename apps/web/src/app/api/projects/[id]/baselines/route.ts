import { and, asc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db, schema } from "@/db";
import { handle } from "@/server/api";
import { assertSameOrigin, requireUser } from "@/server/auth";
import { projectAccess, requireCap } from "@/server/permissions";
import { fromDbWall, loadSnapshot, toDbWall } from "@/server/project-store";

type Ctx = { params: Promise<{ id: string }> };

/** Liste des baselines, avec le détail de l'une d'elles (?index=n). */
export const GET = handle(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const user = await requireUser();
  await projectAccess(user, id);
  const list = await db.select().from(schema.baselines).where(eq(schema.baselines.projectId, id)).orderBy(asc(schema.baselines.index));
  const idx = new URL(req.url).searchParams.get("index");
  let tasks: { taskId: string; start: string | null; finish: string | null; durationMin: number; workMin: number; cost: number }[] = [];
  const b = idx !== null ? list.find((x) => x.index === Number(idx)) : undefined;
  if (b) {
    const rows = await db.select().from(schema.baselineTasks).where(eq(schema.baselineTasks.baselineId, b.id));
    tasks = rows.map((r) => ({ taskId: r.taskId, start: fromDbWall(r.start), finish: fromDbWall(r.finish), durationMin: r.durationMin, workMin: r.workMin, cost: Number(r.cost) }));
  }
  return NextResponse.json({ baselines: list.map((x) => ({ id: x.id, index: x.index, name: x.name, createdAt: x.createdAt })), tasks });
});

const Save = z.object({ index: z.number().int().min(0).max(10), name: z.string().trim().min(1).max(120) });

/** Enregistre une baseline immuable. Un index déjà utilisé n'est jamais écrasé. */
export const POST = handle(async (req: Request, { params }: Ctx) => {
  await assertSameOrigin();
  const { id } = await params;
  const user = await requireUser();
  requireCap(await projectAccess(user, id), "manage");
  const body = Save.parse(await req.json());
  const [exists] = await db.select({ id: schema.baselines.id }).from(schema.baselines).where(and(eq(schema.baselines.projectId, id), eq(schema.baselines.index, body.index)));
  if (exists) return NextResponse.json({ error: `La baseline ${body.index} existe déjà et est immuable. Choisissez un autre index ou supprimez-la.` }, { status: 409 });
  const snap = await loadSnapshot(id);
  const b = await db.transaction(async (tx) => {
    const [bl] = await tx.insert(schema.baselines).values({ projectId: id, index: body.index, name: body.name, createdById: user.id }).returning();
    const rows = snap.tasks.map((t) => ({
      baselineId: bl!.id,
      taskId: t.id,
      start: toDbWall(t.start),
      finish: toDbWall(t.finish),
      durationMin: t.isSummary ? t.computedDurationMin : t.durationMin,
      workMin: t.computedWorkMin,
      cost: String(t.cost),
      assignments: snap.assignments.filter((a) => a.taskId === t.id).map((a) => ({ resourceId: a.resourceId, units: a.units, workMin: a.workMin })),
    }));
    for (let i = 0; i < rows.length; i += 500) await tx.insert(schema.baselineTasks).values(rows.slice(i, i + 500));
    return bl!;
  });
  return NextResponse.json({ id: b.id, index: b.index }, { status: 201 });
});

export const DELETE = handle(async (req: Request, { params }: Ctx) => {
  await assertSameOrigin();
  const { id } = await params;
  const user = await requireUser();
  requireCap(await projectAccess(user, id), "manage");
  const index = Number(new URL(req.url).searchParams.get("index"));
  await db.delete(schema.baselines).where(and(eq(schema.baselines.projectId, id), eq(schema.baselines.index, index)));
  return NextResponse.json({ ok: true });
});
