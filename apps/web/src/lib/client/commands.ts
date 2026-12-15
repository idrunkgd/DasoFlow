"use client";

import type { ProjectSnapshot } from "@/lib/model";
import { newId, type Op } from "@/lib/ops";
import { isPurchaseNode, orderAfter, purchaseIdOf, purchaseNodeId, useProject } from "./store";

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

export function deleteTasks(allIds: string[]) {
  const s = snap();
  const purchaseIds = allIds.filter(isPurchaseNode).map(purchaseIdOf);
  const ids = allIds.filter((x) => !isPurchaseNode(x));
  if (!ids.length) return deletePurchases(purchaseIds);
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
  const gone = new Set(roots.flatMap((id) => [...subtreeIds(s, id)]));
  const extra: Op[] = purchaseIds
    .filter((pid) => {
      const p = s.purchases.find((x) => x.id === pid);
      return p && !(p.taskId && gone.has(p.taskId));
    })
    .map((id) => ({ op: "purchase.delete", id }));
  if (st().dispatch([...roots.map((id) => ({ op: "task.delete" as const, id })), ...extra], { label: "Supprimer" })) {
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

function subtreeIds(s: ProjectSnapshot, id: string): Set<string> {
  const out = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const t of s.tasks) if (t.parentId && out.has(t.parentId) && !out.has(t.id)) {
      out.add(t.id);
      grew = true;
    }
  }
  return out;
}

// ---- Achats --------------------------------------------------------------------

/**
 * Nouvel achat sous une tâche (ou au niveau du projet si `taskId` est nul).
 * Date proposée : début de la tâche parente, sinon aujourd'hui. Le panneau de saisie s'ouvre.
 */
export function createPurchase(taskId: string | null, fields: { name?: string; amount?: number } = {}): string | null {
  const s = snap();
  const parent = taskId ? task(taskId) : null;
  const today = new Date();
  const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  const id = newId();
  const ops: Op[] = [{ op: "purchase.create", purchase: { id, taskId, name: fields.name ?? "", amount: fields.amount ?? 0, date: parent?.start ? parent.start.slice(0, 10) : iso } }];
  if (taskId && s.mindmap.find((m) => m.taskId === taskId)?.collapsed) ops.push({ op: "mindmap.update", taskId, patch: { collapsed: false } });
  if (!st().dispatch(ops, { label: "Nouvel achat" })) return null;
  st().select([purchaseNodeId(id)], purchaseNodeId(id));
  st().openPurchase(id);
  return id;
}

export function deletePurchases(ids: string[]) {
  if (!ids.length) return;
  const s = snap();
  const first = s.purchases.find((p) => p.id === ids[0]);
  if (st().dispatch(ids.map((id) => ({ op: "purchase.delete" as const, id })), { label: ids.length > 1 ? "Supprimer les achats" : "Supprimer l'achat" })) {
    const focus = first?.taskId ?? null;
    st().select(focus ? [focus] : [], focus);
    if (ids.includes(st().openPurchaseId ?? "")) st().openPurchase(null);
  }
}

export function duplicatePurchases(ids: string[]) {
  const s = snap();
  const ops: Op[] = [];
  const created: string[] = [];
  for (const pid of ids) {
    const p = s.purchases.find((x) => x.id === pid);
    if (!p) continue;
    const id = newId();
    const { id: _old, ...fields } = p;
    ops.push({ op: "purchase.create", purchase: { ...fields, id, order: p.order + 0.5, status: "PLANNED", reference: "" } });
    created.push(purchaseNodeId(id));
  }
  if (ops.length && st().dispatch(ops, { label: "Dupliquer l'achat" })) st().select(created, created[0]!);
}

export type DropZone = "before" | "after" | "inside";

/**
 * Glisser-déposer de lignes : déplace les tâches (avec toute leur descendance) avant / après la cible,
 * ou dedans (dernier enfant). Une seule opération annulable. Renvoie un message d'erreur ou null.
 */
export function moveRows(ids: string[], targetId: string, zone: DropZone, targetExpanded: boolean): string | null {
  const s = snap();
  const target = task(targetId);
  if (!target) return null;
  // Ne garder que les racines de la sélection (un enfant suit déjà son parent), dans l'ordre d'affichage.
  const sel = new Set(ids);
  const isUnderSel = (id: string) => {
    for (let p = task(id)?.parentId ?? null; p; p = task(p)?.parentId ?? null) if (sel.has(p)) return true;
    return false;
  };
  const pos = new Map(s.tasks.map((t, i) => [t.id, i]));
  const moving = ids.filter((id) => task(id) && !isUnderSel(id)).sort((a, b) => pos.get(a)! - pos.get(b)!);
  if (!moving.length || sel.has(targetId)) return null;
  for (const id of moving) if (subtreeIds(s, id).has(targetId)) return "Impossible de déplacer une tâche dans sa propre descendance";

  let parentId: string | null;
  let beforeId: string | null; // insérer avant ce frère (null = à la fin)
  const sibs = (p: string | null) => siblings(p).filter((x) => !moving.includes(x.id));
  if (zone === "inside" || (zone === "after" && targetExpanded)) {
    parentId = target.id;
    beforeId = zone === "inside" ? null : (sibs(target.id)[0]?.id ?? null);
  } else {
    parentId = target.parentId;
    const list = sibs(parentId);
    const i = list.findIndex((x) => x.id === target.id);
    beforeId = zone === "before" ? target.id : (list[i + 1]?.id ?? null);
  }
  const list = sibs(parentId);
  const bi = beforeId ? list.findIndex((x) => x.id === beforeId) : list.length;
  const lo = bi > 0 ? list[bi - 1]!.order : (list[0]?.order ?? 1) - 1;
  const hi = bi < list.length ? list[bi]!.order : lo + moving.length + 1;
  const step = (hi - lo) / (moving.length + 1);
  const ops: Op[] = [];
  moving.forEach((id, k) => {
    const t = task(id)!;
    const order = lo + step * (k + 1);
    if (t.parentId === parentId && t.order === order) return;
    ops.push({ op: "task.move", id, parentId, order });
  });
  if (!ops.length) return null;
  st().dispatch(ops, { label: moving.length > 1 ? `Déplacer ${moving.length} lignes` : "Déplacer la ligne" });
  return null;
}
