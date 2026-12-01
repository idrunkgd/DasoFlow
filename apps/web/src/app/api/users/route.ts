import { and, asc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db, schema } from "@/db";
import { handle } from "@/server/api";
import { AuthError, requireUser } from "@/server/auth";

/** Annuaire minimal (nom, e-mail) pour l'ajout de membres ; jamais exposé aux clients externes. */
export const GET = handle(async () => {
  const user = await requireUser();
  if (user.role === "EXTERNAL") throw new AuthError(403, "Accès refusé");
  const users = await db
    .select({ id: schema.users.id, name: schema.users.name, email: schema.users.email, role: schema.users.role })
    .from(schema.users)
    .where(and(eq(schema.users.orgId, user.orgId), eq(schema.users.active, true)))
    .orderBy(asc(schema.users.name));
  return NextResponse.json({ users });
});
