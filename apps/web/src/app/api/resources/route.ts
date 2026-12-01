import { and, asc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db, schema } from "@/db";
import { handle } from "@/server/api";
import { assertSameOrigin, AuthError, requireUser } from "@/server/auth";
import { initialsOf } from "@/lib/utils";

export const GET = handle(async () => {
  const user = await requireUser();
  if (user.role === "EXTERNAL") throw new AuthError(403, "Accès refusé");
  const rows = await db.select().from(schema.resources).where(eq(schema.resources.orgId, user.orgId)).orderBy(asc(schema.resources.name));
  const showCost = ["ADMIN", "PM"].includes(user.role);
  return NextResponse.json({
    resources: rows.map((r) => ({ ...r, costPerHour: showCost && r.costPerHour !== null ? Number(r.costPerHour) : null, costPerDay: showCost && r.costPerDay !== null ? Number(r.costPerDay) : null })),
  });
});

const Body = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1).max(160),
  initials: z.string().trim().max(4).optional(),
  type: z.enum(["WORK", "MATERIAL", "EQUIPMENT", "CONTRACTOR"]).default("WORK"),
  jobTitle: z.string().max(160).default(""),
  department: z.string().max(160).default(""),
  skills: z.array(z.string().trim().min(1).max(60)).max(40).default([]),
  maxUnits: z.number().min(0.05).max(100).default(1),
  costPerHour: z.number().min(0).nullable().optional(),
  costPerDay: z.number().min(0).nullable().optional(),
  calendarId: z.string().uuid().nullable().optional(),
  userId: z.string().uuid().nullable().optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#3434E8"),
  active: z.boolean().default(true),
});

export const POST = handle(async (req: Request) => {
  await assertSameOrigin();
  const user = await requireUser();
  if (!["ADMIN", "PM"].includes(user.role)) throw new AuthError(403, "Seuls les administrateurs et chefs de projet gèrent le pool de ressources");
  const { id, costPerHour, costPerDay, ...b } = Body.parse(await req.json());
  const values = {
    ...b,
    initials: b.initials || initialsOf(b.name),
    costPerHour: costPerHour === null || costPerHour === undefined ? null : String(costPerHour),
    costPerDay: costPerDay === null || costPerDay === undefined ? null : String(costPerDay),
    calendarId: b.calendarId ?? null,
    userId: b.userId ?? null,
  };
  if (id) {
    const r = await db.update(schema.resources).set(values).where(and(eq(schema.resources.id, id), eq(schema.resources.orgId, user.orgId))).returning();
    if (!r.length) return NextResponse.json({ error: "Ressource introuvable" }, { status: 404 });
    return NextResponse.json({ id });
  }
  const [r] = await db.insert(schema.resources).values({ ...values, orgId: user.orgId }).returning();
  return NextResponse.json({ id: r!.id }, { status: 201 });
});
