import { and, asc, eq, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db, schema } from "@/db";
import { OP_PRIORITY, OP_STATUS, OP_TYPES, opRef, type OpenPointDTO } from "@/lib/open-points";
import { handle } from "@/server/api";
import { assertSameOrigin, requireUser } from "@/server/auth";
import { notify } from "@/server/notify";
import { projectAccess, requireCap } from "@/server/permissions";

type Ctx = { params: Promise<{ id: string }> };

async function list(projectId: string): Promise<OpenPointDTO[]> {
  const rows = await db
    .select({ p: schema.openPoints, createdByName: schema.users.name })
    .from(schema.openPoints)
    .leftJoin(schema.users, eq(schema.users.id, schema.openPoints.createdById))
    .where(eq(schema.openPoints.projectId, projectId))
    .orderBy(asc(schema.openPoints.num));
  return rows.map(({ p, createdByName }) => ({
    id: p.id,
    num: p.num,
    type: p.type as OpenPointDTO["type"],
    title: p.title,
    description: p.description,
    raisedBy: p.raisedBy,
    ownerId: p.ownerId,
    ownerName: p.ownerName,
    taskId: p.taskId,
    priority: p.priority as OpenPointDTO["priority"],
    status: p.status as OpenPointDTO["status"],
    dueDate: p.dueDate,
    response: p.response,
    closedAt: p.closedAt?.toISOString() ?? null,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
    createdByName,
  }));
}

/** GET : liste ; ?format=xlsx : export Excel du registre. */
export const GET = handle(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const user = await requireUser();
  await projectAccess(user, id);
  const points = await list(id);
  if (new URL(req.url).searchParams.get("format") !== "xlsx") return NextResponse.json({ points });

  const [project] = await db.select({ code: schema.projects.code, name: schema.projects.name }).from(schema.projects).where(eq(schema.projects.id, id));
  const resources = new Map((await db.select({ id: schema.resources.id, name: schema.resources.name }).from(schema.resources)).map((r) => [r.id, r.name]));
  const tasks = new Map(
    (await db.select({ id: schema.tasks.id, name: schema.tasks.name, wbs: schema.tasks.wbs }).from(schema.tasks).where(eq(schema.tasks.projectId, id))).map((t) => [t.id, `${t.wbs ?? ""} ${t.name}`.trim()]),
  );
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "DasoFlow";
  const ws = wb.addWorksheet("Points ouverts", { views: [{ state: "frozen", ySplit: 1 }] });
  ws.columns = [
    { header: "Réf.", key: "ref", width: 9 },
    { header: "Type", key: "type", width: 12 },
    { header: "Sujet", key: "title", width: 42 },
    { header: "Description", key: "description", width: 50 },
    { header: "Soulevé par", key: "raisedBy", width: 18 },
    { header: "Responsable", key: "owner", width: 20 },
    { header: "Priorité", key: "priority", width: 10 },
    { header: "Statut", key: "status", width: 11 },
    { header: "Ouvert le", key: "created", width: 12 },
    { header: "Échéance", key: "due", width: 12 },
    { header: "Clôturé le", key: "closed", width: 12 },
    { header: "Réponse / décision", key: "response", width: 50 },
    { header: "Tâche liée", key: "task", width: 30 },
  ];
  const d = (iso: string | null) => (iso ? new Date(`${iso.slice(0, 10)}T12:00:00Z`) : null);
  for (const p of points)
    ws.addRow({
      ref: opRef(p.num),
      type: OP_TYPES[p.type]?.label ?? p.type,
      title: p.title,
      description: p.description,
      raisedBy: p.raisedBy,
      owner: p.ownerId ? resources.get(p.ownerId) ?? p.ownerName : p.ownerName,
      priority: OP_PRIORITY[p.priority]?.label ?? p.priority,
      status: OP_STATUS[p.status]?.label ?? p.status,
      created: d(p.createdAt),
      due: d(p.dueDate),
      closed: d(p.closedAt),
      response: p.response,
      task: p.taskId ? tasks.get(p.taskId) ?? "" : "",
    });
  ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF202037" } };
  for (const k of ["created", "due", "closed"]) ws.getColumn(k).numFmt = "dd/mm/yyyy";
  for (const k of ["title", "description", "response"]) ws.getColumn(k).alignment = { wrapText: true, vertical: "top" };
  ws.autoFilter = { from: "A1", to: "M1" };
  const buf = await wb.xlsx.writeBuffer();
  const base = `${project?.code ?? "projet"}-points-ouverts-${new Date().toISOString().slice(0, 10)}`.replace(/[^\w.-]+/g, "_");
  return new Response(buf as ArrayBuffer, {
    headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${base}.xlsx"` },
  });
});

const Body = z.object({
  id: z.string().uuid().optional(),
  type: z.enum(Object.keys(OP_TYPES) as [keyof typeof OP_TYPES]).default("QUESTION"),
  title: z.string().trim().min(1, "Le sujet est obligatoire").max(300),
  description: z.string().max(10000).default(""),
  raisedBy: z.string().trim().max(120).default(""),
  ownerId: z.string().uuid().nullable().default(null),
  ownerName: z.string().trim().max(120).default(""),
  taskId: z.string().uuid().nullable().default(null),
  priority: z.enum(Object.keys(OP_PRIORITY) as [keyof typeof OP_PRIORITY]).default("MEDIUM"),
  status: z.enum(Object.keys(OP_STATUS) as [keyof typeof OP_STATUS]).default("OPEN"),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
  response: z.string().max(10000).default(""),
});

/** Création ou mise à jour. Tout membre qui suit l'avancement peut soulever et traiter un point. */
export const POST = handle(async (req: Request, { params }: Ctx) => {
  await assertSameOrigin();
  const { id } = await params;
  const user = await requireUser();
  requireCap(await projectAccess(user, id), "track");
  const { id: pointId, ...body } = Body.parse(await req.json());
  // Responsable libre : s'il correspond au nom d'une ressource de l'organisation, on la relie (notification).
  if (!body.ownerId && body.ownerName) {
    const [r] = await db
      .select({ id: schema.resources.id })
      .from(schema.resources)
      .innerJoin(schema.projects, eq(schema.projects.orgId, schema.resources.orgId))
      .where(and(eq(schema.projects.id, id), sql`lower(${schema.resources.name}) = lower(${body.ownerName})`));
    if (r) body.ownerId = r.id;
  }
  if (body.ownerId) body.ownerName = "";
  if (body.taskId) {
    const [t] = await db.select({ id: schema.tasks.id }).from(schema.tasks).where(and(eq(schema.tasks.id, body.taskId), eq(schema.tasks.projectId, id)));
    if (!t) body.taskId = null;
  }
  const done = body.status === "CLOSED" || body.status === "CANCELLED";
  const saved = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT id FROM projects WHERE id = ${id} FOR UPDATE`);
    if (pointId) {
      const [prev] = await tx.select().from(schema.openPoints).where(and(eq(schema.openPoints.id, pointId), eq(schema.openPoints.projectId, id)));
      if (!prev) throw new Error("Point introuvable");
      const wasDone = prev.status === "CLOSED" || prev.status === "CANCELLED";
      await tx
        .update(schema.openPoints)
        .set({ ...body, closedAt: done ? (wasDone ? prev.closedAt : new Date()) : null, updatedAt: new Date() })
        .where(eq(schema.openPoints.id, pointId));
      return { id: pointId, num: prev.num, ownerChanged: body.ownerId !== prev.ownerId };
    }
    const [{ n }] = (await tx
      .select({ n: sql<number>`COALESCE(MAX(${schema.openPoints.num}), 0) + 1` })
      .from(schema.openPoints)
      .where(eq(schema.openPoints.projectId, id))) as [{ n: number }];
    const [row] = await tx
      .insert(schema.openPoints)
      .values({ ...body, projectId: id, num: Number(n), createdById: user.id, closedAt: done ? new Date() : null })
      .returning({ id: schema.openPoints.id, num: schema.openPoints.num });
    return { id: row!.id, num: row!.num, ownerChanged: !!body.ownerId };
  });
  // Le responsable (s'il a un compte) est prévenu quand le point lui est confié.
  if (saved.ownerChanged && body.ownerId) {
    const [r] = await db.select({ userId: schema.resources.userId }).from(schema.resources).where(eq(schema.resources.id, body.ownerId));
    if (r?.userId)
      await notify(
        [r.userId],
        { type: "assigned", title: `Point ouvert ${opRef(saved.num)} confié : ${body.title}`, body: body.description.slice(0, 400), link: `/projects/${id}/points?point=${saved.id}` },
        { exclude: user.id },
      );
  }
  return NextResponse.json({ id: saved.id, num: saved.num, points: await list(id) });
});

export const DELETE = handle(async (req: Request, { params }: Ctx) => {
  await assertSameOrigin();
  const { id } = await params;
  const user = await requireUser();
  requireCap(await projectAccess(user, id), "plan");
  const pointId = new URL(req.url).searchParams.get("pointId") ?? "";
  await db.delete(schema.openPoints).where(and(eq(schema.openPoints.id, pointId), eq(schema.openPoints.projectId, id)));
  return NextResponse.json({ ok: true, points: await list(id) });
});
