import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { eq, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db, schema } from "@/db";
import { handle } from "@/server/api";
import { assertSameOrigin, requireUser } from "@/server/auth";
import { projectAccess, requireCap } from "@/server/permissions";

/** Image de couverture d'un projet (carte de la liste des projets). */
type Ctx = { params: Promise<{ id: string }> };
const ROOT = process.env.UPLOAD_DIR ?? path.join(process.cwd(), "data", "uploads");
const MAX = 8 * 1024 * 1024;
const TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif", "image/avif": "avif" };
const file = (id: string) => path.join(ROOT, "covers", id);

export const GET = handle(async (_req: Request, { params }: Ctx) => {
  const { id } = await params;
  const user = await requireUser();
  await projectAccess(user, id);
  const [p] = await db.select({ mime: schema.projects.coverMime }).from(schema.projects).where(eq(schema.projects.id, id));
  if (!p?.mime) return NextResponse.json({ error: "Pas d'image" }, { status: 404 });
  const buf = await readFile(file(id)).catch(() => null);
  if (!buf) return NextResponse.json({ error: "Pas d'image" }, { status: 404 });
  return new Response(new Uint8Array(buf), {
    headers: { "Content-Type": p.mime, "Cache-Control": "private, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff" },
  });
});

export const POST = handle(async (req: Request, { params }: Ctx) => {
  await assertSameOrigin();
  const { id } = await params;
  const user = await requireUser();
  requireCap(await projectAccess(user, id), "manage");
  const form = await req.formData();
  const f = form.get("file");
  if (!(f instanceof File)) return NextResponse.json({ error: "Fichier manquant" }, { status: 400 });
  if (!TYPES[f.type]) return NextResponse.json({ error: "Image PNG, JPEG, WebP, GIF ou AVIF attendue" }, { status: 415 });
  if (f.size > MAX) return NextResponse.json({ error: "Image trop lourde (8 Mo maximum)" }, { status: 413 });
  await mkdir(path.join(ROOT, "covers"), { recursive: true });
  await writeFile(file(id), Buffer.from(await f.arrayBuffer()));
  const [p] = await db
    .update(schema.projects)
    .set({ coverMime: f.type, coverVersion: sql`${schema.projects.coverVersion} + 1` })
    .where(eq(schema.projects.id, id))
    .returning({ v: schema.projects.coverVersion });
  return NextResponse.json({ coverVersion: p!.v });
});

export const DELETE = handle(async (_req: Request, { params }: Ctx) => {
  await assertSameOrigin();
  const { id } = await params;
  const user = await requireUser();
  requireCap(await projectAccess(user, id), "manage");
  await unlink(file(id)).catch(() => undefined);
  await db.update(schema.projects).set({ coverMime: null }).where(eq(schema.projects.id, id));
  return NextResponse.json({ ok: true });
});
