import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db, schema } from "@/db";
import { handle } from "@/server/api";
import { assertSameOrigin, requireUser } from "@/server/auth";
import { projectAccess, requireCap } from "@/server/permissions";

type Ctx = { params: Promise<{ id: string }> };
const Body = z.object({ userId: z.string().uuid(), role: z.enum(["PM", "TEAM_LEADER", "COLLABORATOR", "VIEWER", "EXTERNAL"]).nullable() });

/** Ajoute, modifie (role) ou retire (role: null) un membre du projet. */
export const POST = handle(async (req: Request, { params }: Ctx) => {
  await assertSameOrigin();
  const { id } = await params;
  const user = await requireUser();
  requireCap(await projectAccess(user, id), "manage");
  const b = Body.parse(await req.json());
  const [target] = await db.select({ orgId: schema.users.orgId }).from(schema.users).where(eq(schema.users.id, b.userId));
  if (!target || target.orgId !== user.orgId) return NextResponse.json({ error: "Utilisateur introuvable" }, { status: 404 });
  const where = and(eq(schema.projectMembers.projectId, id), eq(schema.projectMembers.userId, b.userId));
  if (b.role === null) await db.delete(schema.projectMembers).where(where);
  else
    await db
      .insert(schema.projectMembers)
      .values({ projectId: id, userId: b.userId, role: b.role })
      .onConflictDoUpdate({ target: [schema.projectMembers.projectId, schema.projectMembers.userId], set: { role: b.role } });
  return NextResponse.json({ ok: true });
});
