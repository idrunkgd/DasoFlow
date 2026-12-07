import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db, schema } from "@/db";
import { handle } from "@/server/api";
import { assertSameOrigin, requireUser } from "@/server/auth";
import { EMAIL_PREF, smtpConfigured } from "@/server/notify";

/** Mes notifications (40 dernières), nombre de non lues, et préférence e-mail. */
export const GET = handle(async () => {
  const user = await requireUser();
  const [items, [unread], [pref]] = await Promise.all([
    db
      .select({ id: schema.notifications.id, type: schema.notifications.type, title: schema.notifications.title, body: schema.notifications.body, link: schema.notifications.link, readAt: schema.notifications.readAt, createdAt: schema.notifications.createdAt })
      .from(schema.notifications)
      .where(eq(schema.notifications.userId, user.id))
      .orderBy(desc(schema.notifications.createdAt))
      .limit(40),
    db.select({ n: sql<number>`count(*)::int` }).from(schema.notifications).where(and(eq(schema.notifications.userId, user.id), isNull(schema.notifications.readAt))),
    db.select({ value: schema.userPreferences.value }).from(schema.userPreferences).where(and(eq(schema.userPreferences.userId, user.id), eq(schema.userPreferences.key, EMAIL_PREF))),
  ]);
  return NextResponse.json({
    unread: unread?.n ?? 0,
    items: items.map((n) => ({ ...n, readAt: n.readAt?.toISOString() ?? null, createdAt: n.createdAt.toISOString() })),
    email: { available: smtpConfigured(), enabled: pref?.value !== false },
  });
});

const Body = z.union([
  z.object({ action: z.literal("read"), ids: z.array(z.string().uuid()).max(200).optional() }),
  z.object({ action: z.literal("email"), enabled: z.boolean() }),
]);

/** Marquer comme lues (toutes, ou une liste) ; activer / désactiver les e-mails. */
export const POST = handle(async (req: Request) => {
  await assertSameOrigin();
  const user = await requireUser();
  const b = Body.parse(await req.json());
  if (b.action === "email") {
    await db
      .insert(schema.userPreferences)
      .values({ userId: user.id, key: EMAIL_PREF, value: b.enabled })
      .onConflictDoUpdate({ target: [schema.userPreferences.userId, schema.userPreferences.key], set: { value: b.enabled } });
    return NextResponse.json({ ok: true });
  }
  const cond = b.ids?.length ? and(eq(schema.notifications.userId, user.id), inArray(schema.notifications.id, b.ids)) : eq(schema.notifications.userId, user.id);
  await db.update(schema.notifications).set({ readAt: new Date() }).where(and(cond, isNull(schema.notifications.readAt)));
  return NextResponse.json({ ok: true });
});
