import { and, asc, eq, ne } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db, schema } from "@/db";
import { handle } from "@/server/api";
import { assertSameOrigin, AuthError, hashPassword, passwordPolicyError, requireUser } from "@/server/auth";

async function requireAdmin() {
  const u = await requireUser();
  if (u.role !== "ADMIN") throw new AuthError(403, "Réservé aux administrateurs");
  return u;
}

export const GET = handle(async () => {
  const admin = await requireAdmin();
  const users = await db
    .select({ id: schema.users.id, email: schema.users.email, name: schema.users.name, role: schema.users.role, active: schema.users.active, clientId: schema.users.clientId, lastLoginAt: schema.users.lastLoginAt })
    .from(schema.users)
    .where(eq(schema.users.orgId, admin.orgId))
    .orderBy(asc(schema.users.name));
  const clients = await db.select().from(schema.clients).where(eq(schema.clients.orgId, admin.orgId)).orderBy(asc(schema.clients.name));
  return NextResponse.json({ users, clients });
});

const Roles = z.enum(["ADMIN", "PM", "TEAM_LEADER", "COLLABORATOR", "VIEWER", "EXTERNAL"]);
const Create = z.object({
  email: z.string().email().max(200),
  name: z.string().trim().min(1).max(160),
  role: Roles,
  password: z.string().min(1).max(200),
  clientId: z.string().uuid().nullable().optional(),
});

export const POST = handle(async (req: Request) => {
  await assertSameOrigin();
  const admin = await requireAdmin();
  const b = Create.parse(await req.json());
  const err = passwordPolicyError(b.password);
  if (err) return NextResponse.json({ error: err }, { status: 400 });
  if (b.role === "EXTERNAL" && !b.clientId) return NextResponse.json({ error: "Un client externe doit être rattaché à un client" }, { status: 400 });
  const [exists] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, b.email.toLowerCase()));
  if (exists) return NextResponse.json({ error: "Cette adresse est déjà utilisée" }, { status: 409 });
  const [u] = await db
    .insert(schema.users)
    .values({ orgId: admin.orgId, email: b.email.toLowerCase(), name: b.name, role: b.role, passwordHash: await hashPassword(b.password), clientId: b.clientId ?? null })
    .returning({ id: schema.users.id });
  await db.insert(schema.activityLogs).values({ orgId: admin.orgId, userId: admin.id, entity: "user", entityId: u!.id, action: "user.create", diff: { email: b.email, role: b.role } });
  return NextResponse.json({ id: u!.id }, { status: 201 });
});

const Patch = z.object({
  id: z.string().uuid(),
  role: Roles.optional(),
  active: z.boolean().optional(),
  name: z.string().trim().min(1).max(160).optional(),
  password: z.string().max(200).optional(),
  clientId: z.string().uuid().nullable().optional(),
});

export const PATCH = handle(async (req: Request) => {
  await assertSameOrigin();
  const admin = await requireAdmin();
  const { id, password, ...b } = Patch.parse(await req.json());
  if (id === admin.id && (b.role && b.role !== "ADMIN" || b.active === false)) {
    return NextResponse.json({ error: "Vous ne pouvez pas retirer vos propres droits d'administrateur" }, { status: 400 });
  }
  const set: Partial<typeof schema.users.$inferInsert> = { ...b };
  if (password) {
    const err = passwordPolicyError(password);
    if (err) return NextResponse.json({ error: err }, { status: 400 });
    set.passwordHash = await hashPassword(password);
  }
  const r = await db.update(schema.users).set(set).where(and(eq(schema.users.id, id), eq(schema.users.orgId, admin.orgId))).returning({ id: schema.users.id });
  if (!r.length) return NextResponse.json({ error: "Utilisateur introuvable" }, { status: 404 });
  // Désactivation ou changement de mot de passe : les sessions ouvertes sont révoquées.
  if (b.active === false || password) await db.delete(schema.sessions).where(and(eq(schema.sessions.userId, id), ne(schema.sessions.userId, admin.id)));
  await db.insert(schema.activityLogs).values({ orgId: admin.orgId, userId: admin.id, entity: "user", entityId: id, action: "user.update", diff: { ...b, password: password ? "***" : undefined } });
  return NextResponse.json({ ok: true });
});
