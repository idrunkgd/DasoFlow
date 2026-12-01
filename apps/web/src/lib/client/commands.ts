"use client";

import type { ProjectSnapshot } from "@/lib/model";
import { newId, type Op } from "@/lib/ops";
import { orderAfter, useProject } from "./store";

/**
 * Commandes de structure partagées par le Mind Map, le Gantt et la Liste :
 * une même action produit les mêmes opérations quelle que soit la vue.
 */
const st = () => useProject.getState();
const snap = () => st().snap as ProjectSnapshot;
const task = (id: string) => snap().tasks.find((t) => t.id === id);
const siblings = (parentId: string | null) =>
  snap()
    .tasks.filter((t) => t.parentId === parentId)
    .sort((a, b) => a.order - b.order);

export function createSibling(afterId: string | null, fields: { name?: string; isMilestone?: boolean } = {}): string | null {
  const s = snap();
  const ref = afterId ? task(afterId) : null;
  const parentId = ref ? ref.parentId : null;
  const id = newId();
  const ok = st().dispatch(
    [{ op: "task.create", task: { id, parentId, order: orderAfter(s, parentId, afterId), name: fields.name ?? "", isMilestone: fields.isMilestone ?? false, durationMin: fields.isMilestone ? 0 : 480 } }],
    { label: "Nouvelle tâche" },
  );
  if (!ok) return null;
  st().select([id], id);
  return id;
}

export function createChild(parentId: string, fields: { name?: string } = {}): string | null {
  const s = snap();
  const id = newId();
  const ops: Op[] = [{ op: "task.create", task: { id, parentId, order: orderAfter(s, parentId, null), name: fields.name ?? "" } }];
  if (s.mindmap.find((m) => m.taskId === parentId)?.collapsed) ops.push({ op: "mindmap.update", taskId: parentId, patch: { collapsed: false } });
  if (!st().dispatch(ops, { label: "Nouvelle sous-tâche" })) return null;
  st().select([id], id);
  return id;
}

/** SHIFT+TAB : la tâche remonte d'un niveau et se place juste après son ancien parent. */
export function outdent(ids: string[]) {
  const s = snap();
  const ops: Op[] = [];
  for (const id of ids) {
    const t = task(id);
    if (!t?.parentId) continue;
    const parent = task(t.parentId)!;
    ops.push({ op: "task.move", id, parentId: parent.parentId, order: orderAfter(s, parent.parentId, parent.id) + ops.length * 1e-6 });
  }
  if (ops.length) st().dispatch(ops, { label: "Désindenter" });
}

/** Indentation : la tâche devient la dernière sous-tâche de son frère précédent. */
export function indent(ids: string[]) {
  const s = snap();
  const ops: Op[] = [];
  for (const id of ids) {
    const t = task(id);
    if (!t) continue;
    const sib = siblings(t.parentId);
    const i = sib.findIndex((x) => x.id === id);
    const prev = sib[i - 1];
    if (!prev || ids.includes(prev.id)) continue;
    ops.push({ op: "task.move", id, parentId: prev.id, order: orderAfter(s, prev.id, null) + ops.length });
  }
  if (ops.length) st().dispatch(ops, { label: "Indenter" });
}

export function deleteTasks(ids: string[]) {
  const s = snap();
  // Focus sur le frère précédent (ou le parent) après suppression.
  const first = task(ids[0]!);
  let nextFocus: string | null = null;
  if (first) {
    const sib = siblings(first.parentId).filter((x) => !ids.includes(x.id));
    const prev = sib.filter((x) => x.order < first.order).pop();
    nextFocus = prev?.id ?? sib[0]?.id ?? first.parentId;
  }
  const roots = ids.filter((id) => {
    let p = task(id)?.parentId ?? null;
    while (p) {
      if (ids.includes(p)) return false;
      p = s.tasks.find((t) => t.id === p)?.parentId ?? null;
    }
    return true;
  });
  if (st().dispatch(roots.map((id) => ({ op: "task.delete" as const, id })), { label: "Supprimer" })) {
    st().select(nextFocus ? [nextFocus] : [], nextFocus);
  }
}

export function duplicate(ids: string[]) {
  const t = task(ids[ids.length - 1]!);
  if (!t) return;
  st().copyBranches(ids);
  const created = st().pasteBranches(t.parentId, t.order);
  if (created.length) st().select(created, created[0]!);
}

export function moveVertical(id: string, dir: -1 | 1) {
  const t = task(id);
  if (!t) return;
  const sib = siblings(t.parentId);
  const i = sib.findIndex((x) => x.id === id);
  const other = sib[i + dir];
  if (!other) return;
  const beyond = sib[i + dir * 2];
  const order = beyond ? (other.order + beyond.order) / 2 : other.order + dir;
  st().dispatch([{ op: "task.move", id, parentId: t.parentId, order }], { label: "Déplacer" });
}

export function rename(id: string, name: string) {
  const t = task(id);
  if (!t || t.name === name) return;
  st().dispatch([{ op: "task.update", id, patch: { name } }], { label: "Renommer" });
}

/** Nombre de descendants (pour la confirmation de suppression). */
export function countDescendants(ids: string[]): number {
  const s = snap();
  let n = 0;
  const walk = (id: string) => {
    for (const c of s.tasks.filter((t) => t.parentId === id)) {
      n++;
      walk(c.id);
    }
  };
  ids.forEach(walk);
  return n;
}
