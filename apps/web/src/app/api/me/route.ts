import { and, eq, ne } from "drizzle-orm";
import { cookies } from "next/headers";
import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db, schema } from "@/db";
import { handle } from "@/server/api";
import { assertSameOrigin, checkRateLimit, clearFailures, hashPassword, passwordPolicyError, recordFailure, requireUser, SESSION_COOKIE, verifyPassword } from "@/server/auth";

const Body = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: z.string().min(1).max(200),
});

/** Changement de son propre mot de passe. Les autres sessions du compte sont fermées. */
export const PATCH = handle(async (req: Request) => {
  await assertSameOrigin();
  const user = await requireUser();
  const b = Body.parse(await req.json());
  const key = `pw:${user.id}`;
  if (!checkRateLimit(key)) return NextResponse.json({ error: "Trop de tentatives, réessayez dans quelques minutes" }, { status: 429 });
  const [row] = await db.select({ hash: schema.users.passwordHash }).from(schema.users).where(eq(schema.users.id, user.id));
  if (!row || !(await verifyPassword(b.currentPassword, row.hash))) {
    recordFailure(key);
    return NextResponse.json({ error: "Mot de passe actuel incorrect" }, { status: 400 });
  }
  clearFailures(key);
  const err = passwordPolicyError(b.newPassword);
  if (err) return NextResponse.json({ error: err }, { status: 400 });
  if (b.newPassword === b.currentPassword) return NextResponse.json({ error: "Le nouveau mot de passe doit être différent de l'actuel" }, { status: 400 });
  await db.update(schema.users).set({ passwordHash: await hashPassword(b.newPassword) }).where(eq(schema.users.id, user.id));
  const token = (await cookies()).get(SESSION_COOKIE)?.value ?? "";
  const current = createHash("sha256").update(token).digest("hex");
  await db.delete(schema.sessions).where(and(eq(schema.sessions.userId, user.id), ne(schema.sessions.id, current)));
  await db.insert(schema.activityLogs).values({ orgId: user.orgId, userId: user.id, entity: "user", entityId: user.id, action: "user.password", diff: {} });
  return NextResponse.json({ ok: true });
});

/** Compte connecté (identité minimale pour l'interface). */
export const GET = handle(async () => {
  const user = await requireUser();
  return NextResponse.json({ user: { id: user.id, name: user.name, email: user.email, role: user.role } });
});
