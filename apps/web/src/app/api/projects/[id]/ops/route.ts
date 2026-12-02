import { NextResponse } from "next/server";
import { z } from "zod";
import { handle } from "@/server/api";
import { assertSameOrigin, requireUser } from "@/server/auth";
import { emitProjectChange } from "@/server/events";
import { authorizeOps, projectAccess } from "@/server/permissions";
import { commitOps } from "@/server/project-store";
import type { Op } from "@/lib/ops";

const Body = z.object({
  ops: z.array(z.object({ op: z.string() }).passthrough()).min(1).max(5000),
  clientId: z.string().max(100),
});

const KNOWN = new Set([
  "task.create",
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
  const r = await commitOps({ projectId: id, userId: user.id, orgId: user.orgId, ops });
  emitProjectChange({ projectId: id, version: r.version, userId: user.id, clientId: body.clientId });
  return NextResponse.json({ snapshot: r.snapshot, version: r.version });
});
