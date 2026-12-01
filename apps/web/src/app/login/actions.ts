"use server";

import { eq } from "drizzle-orm";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db, schema } from "@/db";
import { checkRateLimit, clearFailures, createSession, destroySession, hashPassword, recordFailure, verifyPassword } from "@/server/auth";

const Login = z.object({ email: z.string().email().max(200), password: z.string().min(1).max(200), next: z.string().default("/") });

// Empreinte bcrypt factice pour égaliser le temps de réponse quand l'utilisateur n'existe pas.
let dummyHash: Promise<string> | null = null;
const getDummyHash = () => (dummyHash ??= hashPassword("dasoflow-timing-guard"));

export async function loginAction(_: { error: string | null }, form: FormData): Promise<{ error: string | null }> {
  const parsed = Login.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: "Identifiants invalides" };
  const email = parsed.data.email.toLowerCase();
  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  const key = `${ip}|${email}`;
  if (!checkRateLimit(key)) return { error: "Trop de tentatives. Réessayez dans 15 minutes." };

  const [user] = await db.select().from(schema.users).where(eq(schema.users.email, email)).limit(1);
  const ok = await verifyPassword(parsed.data.password, user?.passwordHash ?? (await getDummyHash()));
  if (!user || !ok || !user.active) {
    recordFailure(key);
    return { error: "Adresse e-mail ou mot de passe incorrect" };
  }
  clearFailures(key);
  await createSession(user.id);
  await db.update(schema.users).set({ lastLoginAt: new Date() }).where(eq(schema.users.id, user.id));
  const next = parsed.data.next.startsWith("/") && !parsed.data.next.startsWith("//") ? parsed.data.next : "/";
  redirect(next);
}

export async function logoutAction() {
  await destroySession();
  redirect("/login");
}
