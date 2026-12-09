import { NextResponse } from "next/server";
import { z } from "zod";
import { handle } from "@/server/api";
import { assertSameOrigin, requireUser } from "@/server/auth";
import { inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { emitProjectChange } from "@/server/events";
import { notify } from "@/server/notify";
import { authorizeOps, projectAccess } from "@/server/permissions";
import { commitOps } from "@/server/project-store";
import type { Op } from "@/lib/ops";

const Body = z.object({
  ops: z.array(z.object({ op: z.string() }).passthrough()).min(1).max(5000),
  clientId: z.string().max(100),
});

const KNOWN = new Set([
  "task.create",
  "project.start",
  "check.create",
  "check.update",
  "check.delete",
  "purchase.create",
  "purchase.update",
  "purchase.delete",
  "task.update",
  "task.move",
  "task.delete",
  "task.restore",
  "task.work",
  "dep.create",
  "dep.update",
  "dep.delete",
  "assign.set",
  "assign.remove",
  "assign.restore",
  "mindmap.update",
  "label.set",
]);

export const POST = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  await assertSameOrigin();
  const { id } = await params;
  const user = await requireUser();
  const access = await projectAccess(user, id);
  const body = Body.parse(await req.json());
  const ops = body.ops as unknown as Op[];
  for (const op of ops) if (!KNOWN.has(op.op)) return NextResponse.json({ error: `Opération inconnue : ${op.op}` }, { status: 400 });
  authorizeOps(access, ops);
  // Affectations nouvelles (et non simples changements d'unités) : la personne liée à la ressource est prévenue.
  const pairs = ops.filter((o): o is Extract<Op, { op: "assign.set" }> => o.op === "assign.set").map((o) => ({ taskId: o.taskId, resourceId: o.resourceId }));
  const existing = pairs.length
    ? await db
        .select({ taskId: schema.resourceAssignments.taskId, resourceId: schema.resourceAssignments.resourceId })
        .from(schema.resourceAssignments)
        .where(inArray(schema.resourceAssignments.taskId, [...new Set(pairs.map((p) => p.taskId))]))
    : [];
  const r = await commitOps({ projectId: id, userId: user.id, orgId: user.orgId, ops });
  emitProjectChange({ projectId: id, version: r.version, userId: user.id, clientId: body.clientId });
  const added = pairs.filter((p) => !existing.some((e) => e.taskId === p.taskId && e.resourceId === p.resourceId) && r.snapshot.assignments.some((a) => a.taskId === p.taskId && a.resourceId === p.resourceId));
  if (added.length) {
    const res = await db.select({ id: schema.resources.id, userId: schema.resources.userId }).from(schema.resources).where(inArray(schema.resources.id, [...new Set(added.map((a) => a.resourceId))]));
    for (const a of added) {
      const uid = res.find((x) => x.id === a.resourceId)?.userId;
      const t = r.snapshot.tasks.find((x) => x.id === a.taskId);
      if (!uid || !t) continue;
      const when = t.start && t.finish ? `Du ${t.start.slice(8, 10)}/${t.start.slice(5, 7)} au ${t.finish.slice(8, 10)}/${t.finish.slice(5, 7)}/${t.finish.slice(2, 4)}` : "";
      await notify([uid], { type: "assigned", title: `${user.name} vous a affecté à « ${t.name || "Sans nom"} » (${r.snapshot.project.code || r.snapshot.project.name})`, body: when, link: `/projects/${id}/gantt?task=${t.id}` }, { exclude: user.id }).catch((e) => console.error("[notifications]", e));
    }
  }
  return NextResponse.json({ snapshot: r.snapshot, version: r.version });
});
