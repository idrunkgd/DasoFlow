import { NextResponse } from "next/server";
import { z } from "zod";
import { assertSameOrigin, AuthError, requireUser } from "@/server/auth";
import { handle } from "@/server/api";
import { createProject } from "@/server/project-service";
import { listProjects } from "@/server/queries";
import { db, schema } from "@/db";
import { and, eq } from "drizzle-orm";

export const GET = handle(async (req: Request) => {
  const user = await requireUser();
  const url = new URL(req.url);
  const projects = await listProjects(user, { includeArchived: url.searchParams.get("archived") === "1", templates: url.searchParams.get("templates") === "1" });
  return NextResponse.json({ projects });
});

const Create = z.object({
  code: z.string().trim().min(1).max(24),
  name: z.string().trim().min(1).max(200),
  description: z.string().max(5000).optional(),
  clientName: z.string().trim().max(200).optional(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  budget: z.number().nonnegative().nullable().optional(),
});

export const POST = handle(async (req: Request) => {
  await assertSameOrigin();
  const user = await requireUser();
  if (!["ADMIN", "PM"].includes(user.role)) throw new AuthError(403, "Seuls les administrateurs et chefs de projet créent des projets");
  const body = Create.parse(await req.json());
  let clientId: string | null = null;
  if (body.clientName) {
    const [c] = await db.select().from(schema.clients).where(and(eq(schema.clients.orgId, user.orgId), eq(schema.clients.name, body.clientName)));
    clientId = c?.id ?? (await db.insert(schema.clients).values({ orgId: user.orgId, name: body.clientName }).returning())[0]!.id;
  }
  const [dup] = await db.select({ id: schema.projects.id }).from(schema.projects).where(and(eq(schema.projects.orgId, user.orgId), eq(schema.projects.code, body.code)));
  if (dup) return NextResponse.json({ error: "Ce code projet existe déjà" }, { status: 409 });
  const p = await createProject({ orgId: user.orgId, userId: user.id, ...body, clientId, startDate: `${body.startDate}T08:00` });
  return NextResponse.json({ id: p.id }, { status: 201 });
});
