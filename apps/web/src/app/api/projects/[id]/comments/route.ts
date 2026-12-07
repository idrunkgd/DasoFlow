import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db, schema } from "@/db";
import { handle } from "@/server/api";
import { assertSameOrigin, AuthError, requireUser } from "@/server/auth";
import { notify, usersOfTask } from "@/server/notify";
import { projectAccess, requireCap } from "@/server/permissions";

type Ctx = { params: Promise<{ id: string }> };

async function taskOf(projectId: string, taskId: string) {
  const [t] = await db.select({ id: schema.tasks.id, name: schema.tasks.name, num: schema.tasks.num }).from(schema.tasks).where(and(eq(schema.tasks.id, taskId), eq(schema.tasks.projectId, projectId)));
  if (!t) throw new AuthError(403, "Tâche introuvable dans ce projet");
  return t;
}

/** Fil de commentaires d'une tâche (?taskId=…), ou nombre de commentaires par tâche du projet (?counts=1). */
export const GET = handle(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const user = await requireUser();
  await projectAccess(user, id);
  const url = new URL(req.url);
  if (url.searchParams.get("counts")) {
    const rows = await db
      .select({ taskId: schema.comments.taskId, n: sql<number>`count(*)::int` })
      .from(schema.comments)
      .where(eq(schema.comments.projectId, id))
      .groupBy(schema.comments.taskId);
    return NextResponse.json({ counts: Object.fromEntries(rows.filter((r) => r.taskId).map((r) => [r.taskId, r.n])) });
  }
  const taskId = z.string().uuid().parse(url.searchParams.get("taskId"));
  const rows = await db
    .select({ id: schema.comments.id, body: schema.comments.body, mentions: schema.comments.mentions, createdAt: schema.comments.createdAt, editedAt: schema.comments.editedAt, authorId: schema.comments.authorId, authorName: schema.users.name })
    .from(schema.comments)
    .innerJoin(schema.users, eq(schema.users.id, schema.comments.authorId))
    .where(and(eq(schema.comments.projectId, id), eq(schema.comments.taskId, taskId)))
    .orderBy(asc(schema.comments.createdAt));
  return NextResponse.json({ comments: rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString(), editedAt: r.editedAt?.toISOString() ?? null })) });
});

const Post = z.object({ taskId: z.string().uuid(), body: z.string().trim().min(1).max(5000), mentions: z.array(z.string().uuid()).max(50).default([]) });

/** Nouveau commentaire : notifie les personnes mentionnées, les responsables de la tâche et ceux qui suivent déjà le fil. */
export const POST = handle(async (req: Request, { params }: Ctx) => {
  await assertSameOrigin();
  const { id } = await params;
  const user = await requireUser();
  requireCap(await projectAccess(user, id), "track");
  const b = Post.parse(await req.json());
  const task = await taskOf(id, b.taskId);
  // Seules les mentions de comptes de l'organisation encore présentes dans le texte sont gardées.
  const known = b.mentions.length
    ? await db.select({ id: schema.users.id, name: schema.users.name }).from(schema.users).where(and(inArray(schema.users.id, b.mentions), eq(schema.users.orgId, user.orgId)))
    : [];
  const mentions = known.filter((u) => b.body.includes(`@${u.name}`)).map((u) => u.id);
  const [c] = await db.insert(schema.comments).values({ projectId: id, taskId: b.taskId, authorId: user.id, body: b.body, mentions }).returning({ id: schema.comments.id, createdAt: schema.comments.createdAt });
  const [p] = await db.select({ code: schema.projects.code, name: schema.projects.name }).from(schema.projects).where(eq(schema.projects.id, id));
  const link = `/projects/${id}/gantt?task=${b.taskId}`;
  const where = `« ${task.name} » (${p?.code || p?.name})`;
  const excerpt = b.body.length > 400 ? `${b.body.slice(0, 400)}…` : b.body;
  await notify(mentions, { type: "mention", title: `${user.name} vous a mentionné sur ${where}`, body: excerpt, link }, { exclude: user.id });
  const followers = await db.selectDistinct({ id: schema.comments.authorId }).from(schema.comments).where(eq(schema.comments.taskId, b.taskId));
  const others = [...(await usersOfTask(b.taskId)), ...followers.map((f) => f.id)].filter((u) => !mentions.includes(u));
  await notify(others, { type: "comment", title: `${user.name} a commenté ${where}`, body: excerpt, link }, { exclude: user.id });
  await db.insert(schema.activityLogs).values({ orgId: user.orgId, projectId: id, userId: user.id, entity: "comment", entityId: c!.id, action: "comment.create", diff: { taskId: b.taskId } });
  return NextResponse.json({ id: c!.id, createdAt: c!.createdAt.toISOString(), mentions }, { status: 201 });
});

const Patch = z.object({ commentId: z.string().uuid(), body: z.string().trim().min(1).max(5000) });

/** Modifier son propre commentaire. */
export const PATCH = handle(async (req: Request, { params }: Ctx) => {
  await assertSameOrigin();
  const { id } = await params;
  const user = await requireUser();
  await projectAccess(user, id);
  const b = Patch.parse(await req.json());
  const r = await db
    .update(schema.comments)
    .set({ body: b.body, editedAt: new Date() })
    .where(and(eq(schema.comments.id, b.commentId), eq(schema.comments.projectId, id), eq(schema.comments.authorId, user.id)))
    .returning({ id: schema.comments.id });
  if (!r.length) return NextResponse.json({ error: "Seul l'auteur peut modifier ce commentaire" }, { status: 403 });
  return NextResponse.json({ ok: true });
});

/** Supprimer un commentaire : son auteur, ou un administrateur. */
export const DELETE = handle(async (req: Request, { params }: Ctx) => {
  await assertSameOrigin();
  const { id } = await params;
  const user = await requireUser();
  await projectAccess(user, id);
  const commentId = z.string().uuid().parse(new URL(req.url).searchParams.get("commentId"));
  const cond = user.role === "ADMIN" ? and(eq(schema.comments.id, commentId), eq(schema.comments.projectId, id)) : and(eq(schema.comments.id, commentId), eq(schema.comments.projectId, id), eq(schema.comments.authorId, user.id));
  const r = await db.delete(schema.comments).where(cond).returning({ id: schema.comments.id });
  if (!r.length) return NextResponse.json({ error: "Seul l'auteur ou un administrateur peut supprimer ce commentaire" }, { status: 403 });
  return NextResponse.json({ ok: true });
});
