import { randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { and, desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db, schema } from "@/db";
import { handle } from "@/server/api";
import { assertSameOrigin, requireUser } from "@/server/auth";
import { projectAccess, requireCap } from "@/server/permissions";

type Ctx = { params: Promise<{ id: string }> };
const ROOT = process.env.UPLOAD_DIR ?? path.join(process.cwd(), "data", "uploads");
const MAX = Number(process.env.UPLOAD_MAX_MB ?? 50) * 1024 * 1024;
const BLOCKED = /\.(exe|bat|cmd|com|scr|msi|ps1|sh|js|html?|svg)$/i;

export const GET = handle(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const user = await requireUser();
  await projectAccess(user, id);
  const fileId = new URL(req.url).searchParams.get("download");
  if (fileId) {
    const [a] = await db.select().from(schema.attachments).where(and(eq(schema.attachments.id, fileId), eq(schema.attachments.projectId, id)));
    if (!a) return NextResponse.json({ error: "Document introuvable" }, { status: 404 });
    const buf = await readFile(path.join(ROOT, a.storagePath));
    return new Response(new Uint8Array(buf), {
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(a.name)}`,
        "X-Content-Type-Options": "nosniff",
      },
    });
  }
  const list = await db
    .select({ a: schema.attachments, by: schema.users.name })
    .from(schema.attachments)
    .leftJoin(schema.users, eq(schema.users.id, schema.attachments.uploadedById))
    .where(eq(schema.attachments.projectId, id))
    .orderBy(desc(schema.attachments.createdAt));
  return NextResponse.json({ attachments: list.map(({ a, by }) => ({ id: a.id, name: a.name, mime: a.mime, size: a.size, taskId: a.taskId, createdAt: a.createdAt, uploadedBy: by })) });
});

export const POST = handle(async (req: Request, { params }: Ctx) => {
  await assertSameOrigin();
  const { id } = await params;
  const user = await requireUser();
  requireCap(await projectAccess(user, id), "track");
  const form = await req.formData();
  const file = form.get("file");
  const taskId = (form.get("taskId") as string | null) || null;
  if (!(file instanceof File)) return NextResponse.json({ error: "Fichier manquant" }, { status: 400 });
  if (file.size > MAX) return NextResponse.json({ error: "Fichier trop volumineux" }, { status: 413 });
  if (BLOCKED.test(file.name)) return NextResponse.json({ error: "Type de fichier refusé" }, { status: 415 });
  if (taskId) {
    const [t] = await db.select({ id: schema.tasks.id }).from(schema.tasks).where(and(eq(schema.tasks.id, taskId), eq(schema.tasks.projectId, id)));
    if (!t) return NextResponse.json({ error: "Tâche introuvable" }, { status: 404 });
  }
  const rel = path.join(id, `${randomUUID()}`);
  await mkdir(path.join(ROOT, id), { recursive: true });
  await writeFile(path.join(ROOT, rel), Buffer.from(await file.arrayBuffer()));
  const [a] = await db
    .insert(schema.attachments)
    .values({ projectId: id, taskId, name: path.basename(file.name).slice(0, 250), mime: file.type || "application/octet-stream", size: file.size, storagePath: rel, uploadedById: user.id })
    .returning();
  return NextResponse.json({ id: a!.id }, { status: 201 });
});

export const DELETE = handle(async (req: Request, { params }: Ctx) => {
  await assertSameOrigin();
  const { id } = await params;
  const user = await requireUser();
  requireCap(await projectAccess(user, id), "plan");
  const fileId = new URL(req.url).searchParams.get("fileId") ?? "";
  const [a] = await db.delete(schema.attachments).where(and(eq(schema.attachments.id, fileId), eq(schema.attachments.projectId, id))).returning();
  if (a) await unlink(path.join(ROOT, a.storagePath)).catch(() => undefined);
  return NextResponse.json({ ok: true });
});
