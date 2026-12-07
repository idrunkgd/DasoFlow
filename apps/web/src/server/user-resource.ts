import "server-only";
import { and, eq, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { initialsOf } from "@/lib/utils";

/**
 * Garantit qu'un compte a sa ressource (pour l'affecter aux tâches et alimenter « Mes tâches ») :
 * ressource déjà liée → rien ; ressource active du même nom sans compte → liée ; sinon créée.
 * Renvoie l'identifiant de la ressource et ce qui a été fait.
 */
export async function ensureUserResource(u: { id: string; orgId: string; name: string }): Promise<{ id: string; action: "existing" | "linked" | "created" }> {
  const [linked] = await db.select({ id: schema.resources.id }).from(schema.resources).where(eq(schema.resources.userId, u.id));
  if (linked) return { id: linked.id, action: "existing" };
  const [same] = await db
    .select({ id: schema.resources.id })
    .from(schema.resources)
    .where(and(eq(schema.resources.orgId, u.orgId), isNull(schema.resources.userId), eq(schema.resources.type, "WORK"), sql`lower(${schema.resources.name}) = lower(${u.name})`))
    .limit(1);
  if (same) {
    await db.update(schema.resources).set({ userId: u.id, active: true }).where(eq(schema.resources.id, same.id));
    return { id: same.id, action: "linked" };
  }
  const [r] = await db
    .insert(schema.resources)
    .values({ orgId: u.orgId, name: u.name, initials: initialsOf(u.name), type: "WORK", userId: u.id, maxUnits: 1 })
    .returning({ id: schema.resources.id });
  return { id: r!.id, action: "created" };
}

/** Garde le nom de la ressource liée aligné sur celui du compte. */
export async function renameUserResource(userId: string, name: string) {
  await db.update(schema.resources).set({ name, initials: initialsOf(name) }).where(eq(schema.resources.userId, userId));
}
