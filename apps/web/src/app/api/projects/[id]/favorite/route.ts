import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db, schema } from "@/db";
import { handle } from "@/server/api";
import { assertSameOrigin, requireUser } from "@/server/auth";
import { projectAccess } from "@/server/permissions";

export const POST = handle(async (_req: Request, { params }: { params: Promise<{ id: string }> }) => {
  await assertSameOrigin();
  const { id } = await params;
  const user = await requireUser();
  await projectAccess(user, id);
  const where = and(eq(schema.projectFavorites.projectId, id), eq(schema.projectFavorites.userId, user.id));
  const [f] = await db.select().from(schema.projectFavorites).where(where);
  if (f) await db.delete(schema.projectFavorites).where(where);
  else await db.insert(schema.projectFavorites).values({ projectId: id, userId: user.id });
  return NextResponse.json({ favorite: !f });
});
