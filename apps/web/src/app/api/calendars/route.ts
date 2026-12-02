import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db, schema } from "@/db";
import { handle } from "@/server/api";
import { assertSameOrigin, AuthError, requireUser } from "@/server/auth";

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("createCalendar"), name: z.string().trim().min(1).max(120), baseId: z.string().uuid().nullable() }),
  z.object({
    action: z.literal("addException"),
    calendarId: z.string().uuid(),
    name: z.string().max(120).default(""),
    start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    end: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    working: z.boolean().default(false),
  }),
  z.object({ action: z.literal("deleteException"), id: z.string().uuid() }),
]);

/** Gestion des calendriers (jours fériés, congés, absences). Les projets concernés sont recalculés à leur prochaine ouverture ou modification. */
export const POST = handle(async (req: Request) => {
  await assertSameOrigin();
  const user = await requireUser();
  if (user.role !== "ADMIN") throw new AuthError(403, "Seuls les administrateurs gèrent les calendriers");
  const b = Body.parse(await req.json());
  if (b.action === "createCalendar") {
    const [c] = await db.insert(schema.calendars).values({ orgId: user.orgId, name: b.name, baseId: b.baseId, week: b.baseId ? null : undefined }).returning();
    return NextResponse.json({ id: c!.id });
  }
  if (b.action === "addException") {
    const [c] = await db.select().from(schema.calendars).where(and(eq(schema.calendars.id, b.calendarId), eq(schema.calendars.orgId, user.orgId)));
    if (!c) return NextResponse.json({ error: "Calendrier introuvable" }, { status: 404 });
    if (b.end < b.start) return NextResponse.json({ error: "La fin précède le début" }, { status: 400 });
    const [e] = await db.insert(schema.calendarExceptions).values({ calendarId: c.id, name: b.name, start: b.start, end: b.end, working: b.working, intervals: b.working ? [[480, 720], [780, 1020]] : null }).returning();
    return NextResponse.json({ id: e!.id });
  }
  const [e] = await db.select({ calendarId: schema.calendarExceptions.calendarId, orgId: schema.calendars.orgId }).from(schema.calendarExceptions).innerJoin(schema.calendars, eq(schema.calendars.id, schema.calendarExceptions.calendarId)).where(eq(schema.calendarExceptions.id, b.id));
  if (!e || e.orgId !== user.orgId) return NextResponse.json({ error: "Exception introuvable" }, { status: 404 });
  await db.delete(schema.calendarExceptions).where(eq(schema.calendarExceptions.id, b.id));
  return NextResponse.json({ ok: true });
});
