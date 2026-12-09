"use client";

import { toast } from "sonner";
import { create } from "zustand";
import type { ProjectSnapshot, TaskDTO } from "@/lib/model";
import { applyOps, invertOps, newId, OpError, subtree, type Op } from "@/lib/ops";
import { syncProjectStartOps } from "@/lib/project-start";
import { syncStatusOps } from "@/lib/status-sync";
import { recompute } from "@/lib/schedule";

export type Capability = "read" | "track" | "plan" | "manage";
export type SyncStatus = "idle" | "saving" | "offline" | "error";

interface HistoryEntry {
  ops: Op[];
  inverse: Op[];
  label?: string;
}

export interface ClipboardBranch {
  tasks: TaskDTO[];
  rootIds: string[];
}

interface ProjectStore {
  clientId: string;
  projectId: string | null;
  base: ProjectSnapshot | null;
  snap: ProjectSnapshot | null;
  pending: Op[][];
  inflight: boolean;
  status: SyncStatus;
  role: string | null;
  caps: Capability[];
  loadError: string | null;
  /** Sélection partagée entre les vues (conservée lors des changements de vue). */
  selection: string[];
  focusId: string | null;
  editingId: string | null;
  /** Texte initial quand l'édition démarre par une saisie directe. */
  editSeed: string | null;
  openTaskId: string | null;
  /** Achat ouvert dans le panneau latéral. */
  openPurchaseId: string | null;
  undoStack: HistoryEntry[];
  redoStack: HistoryEntry[];
  clipboard: ClipboardBranch | null;
  /** Filtre texte partagé entre vues compatibles. */
  filter: string;

  load: (projectId: string) => Promise<void>;
  refresh: () => Promise<void>;
  replaceSnapshot: (s: ProjectSnapshot) => void;
  dispatch: (ops: Op[], opts?: { undoable?: boolean; label?: string }) => boolean;
  undo: () => void;
  redo: () => void;
  select: (ids: string[], focus?: string | null) => void;
  setEditing: (id: string | null, seed?: string | null) => void;
  openTask: (id: string | null) => void;
  openPurchase: (id: string | null) => void;
  setFilter: (f: string) => void;
  copyBranches: (ids: string[]) => void;
  pasteBranches: (targetParentId: string | null, afterOrder: number) => string[];
  can: (c: Capability) => boolean;
}

/** Identifiant des nœuds « achat » dans les vues (Mind Map, sélection partagée). */
export const PURCHASE_NODE = "p:";
export const purchaseNodeId = (id: string) => `${PURCHASE_NODE}${id}`;
export const isPurchaseNode = (nodeId: string) => nodeId.startsWith(PURCHASE_NODE);
export const purchaseIdOf = (nodeId: string) => nodeId.slice(PURCHASE_NODE.length);

const clientId = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Math.random());

async function postOps(projectId: string, ops: Op[]) {
  const res = await fetch(`/api/projects/${projectId}/ops`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ops, clientId }),
  });
  const data = (await res.json().catch(() => ({}))) as { snapshot?: ProjectSnapshot; error?: string };
  return { ok: res.ok, status: res.status, data };
}

export const useProject = create<ProjectStore>((set, get) => {
  const rebuild = (base: ProjectSnapshot, pending: Op[][]): ProjectSnapshot => {
    if (pending.length === 0) return base;
    try {
      return recompute(applyOps(base, pending.flat()));
    } catch {
      return base;
    }
  };

  const flush = async () => {
    const s = get();
    if (s.inflight || s.pending.length === 0 || !s.projectId) return;
    const batch = s.pending.flat();
    const count = s.pending.length;
    set({ inflight: true, status: "saving" });
    try {
      const r = await postOps(s.projectId, batch);
      const rest = get().pending.slice(count);
      if (r.ok && r.data.snapshot) {
        set({ base: r.data.snapshot, pending: rest, snap: rebuild(r.data.snapshot, rest), inflight: false, status: "idle" });
      } else if (r.status === 401) {
        window.location.href = `/login?next=${encodeURIComponent(location.pathname)}`;
      } else {
        // Refus du serveur (droits, conflit) : on annule localement ce lot.
        toast.error(r.data.error ?? "Modification refusée par le serveur");
        const base = get().base!;
        set({ pending: rest, snap: rebuild(base, rest), inflight: false, status: "error", undoStack: get().undoStack.slice(0, -1) });
      }
    } catch {
      // Réseau indisponible : on conserve les modifications et on réessaie.
      set({ inflight: false, status: "offline" });
      setTimeout(() => void flush(), 3000);
      return;
    }
    if (get().pending.length) void flush();
  };

  let events: EventSource | null = null;
  const subscribe = (projectId: string) => {
    events?.close();
    if (typeof EventSource === "undefined") return;
    events = new EventSource(`/api/projects/${projectId}/events`);
    events.addEventListener("change", (ev) => {
      const d = JSON.parse((ev as MessageEvent).data) as { version: number; clientId: string };
      const s = get();
      if (d.clientId === clientId || !s.base || d.version <= s.base.project.version) return;
      if (s.pending.length === 0 && !s.inflight) void get().refresh();
    });
  };

  return {
    clientId,
    projectId: null,
    base: null,
    snap: null,
    pending: [],
    inflight: false,
    status: "idle",
    role: null,
    caps: [],
    loadError: null,
    selection: [],
    focusId: null,
    editingId: null,
    editSeed: null,
    openTaskId: null,
    openPurchaseId: null,
    undoStack: [],
    redoStack: [],
    clipboard: null,
    filter: "",

    load: async (projectId) => {
      if (get().projectId === projectId && get().snap) return;
      set({ projectId, snap: null, base: null, loadError: null, selection: [], focusId: null, undoStack: [], redoStack: [], pending: [], openTaskId: null, openPurchaseId: null });
      const res = await fetch(`/api/projects/${projectId}`);
      if (!res.ok) {
        const d = (await res.json().catch(() => ({}))) as { error?: string };
        set({ loadError: d.error ?? "Projet inaccessible" });
        return;
      }
      const d = (await res.json()) as { snapshot: ProjectSnapshot; role: string; capabilities: Capability[] };
      set({ base: d.snapshot, snap: d.snapshot, role: d.role, caps: d.capabilities });
      subscribe(projectId);
    },

    refresh: async () => {
      const id = get().projectId;
      if (!id) return;
      const res = await fetch(`/api/projects/${id}`);
      if (!res.ok) return;
      const d = (await res.json()) as { snapshot: ProjectSnapshot };
      if (get().pending.length === 0) set({ base: d.snapshot, snap: d.snapshot });
    },

    replaceSnapshot: (s) => set({ base: s, snap: rebuild(s, get().pending) }),

    dispatch: (rawOps, opts = {}) => {
      const s = get();
      if (!s.snap || rawOps.length === 0) return false;
      const ops = syncProjectStartOps(s.snap, syncStatusOps(s.snap, rawOps));
      const moved = ops.find((o): o is Extract<Op, { op: "project.start" }> => o.op === "project.start" && !rawOps.includes(o));
      if (!s.caps.includes("track")) {
        toast.error("Lecture seule");
        return false;
      }
      let next: ProjectSnapshot;
      let inverse: Op[];
      try {
        inverse = opts.undoable === false ? [] : invertOps(s.snap, ops);
        next = recompute(applyOps(s.snap, ops));
      } catch (e) {
        toast.error(e instanceof OpError || e instanceof Error ? e.message : "Opération impossible");
        return false;
      }
      const ids = new Set([...next.tasks.map((t) => t.id), ...next.purchases.map((p) => purchaseNodeId(p.id))]);
      set({
        snap: next,
        pending: [...s.pending, ops],
        undoStack: opts.undoable === false ? s.undoStack : [...s.undoStack.slice(-199), { ops, inverse, label: opts.label }],
        redoStack: opts.undoable === false ? s.redoStack : [],
        selection: s.selection.filter((x) => ids.has(x)),
        focusId: s.focusId && ids.has(s.focusId) ? s.focusId : null,
      });
      if (moved) {
        const d = moved.startDate.slice(0, 10).split("-").reverse().join("/");
        toast.info(`Début du projet avancé au ${d} pour pouvoir placer la tâche à cette date (Ctrl+Z pour annuler).`);
      }
      void flush();
      return true;
    },

    undo: () => {
      const s = get();
      const e = s.undoStack[s.undoStack.length - 1];
      if (!e) return;
      set({ undoStack: s.undoStack.slice(0, -1) });
      if (get().dispatch(e.inverse, { undoable: false })) set({ redoStack: [...get().redoStack, e] });
    },

    redo: () => {
      const s = get();
      const e = s.redoStack[s.redoStack.length - 1];
      if (!e) return;
      set({ redoStack: s.redoStack.slice(0, -1) });
      if (get().dispatch(e.ops, { undoable: false })) set({ undoStack: [...get().undoStack, e] });
    },

    select: (ids, focus) => set({ selection: ids, focusId: focus === undefined ? (ids[ids.length - 1] ?? null) : focus }),
    setEditing: (id, seed = null) => set({ editingId: id, editSeed: seed }),
    openTask: (id) => set(id ? { openTaskId: id, openPurchaseId: null } : { openTaskId: null }),
    openPurchase: (id) => set(id ? { openPurchaseId: id, openTaskId: null } : { openPurchaseId: null }),
    setFilter: (f) => set({ filter: f }),

    copyBranches: (ids) => {
      const snap = get().snap;
      if (!snap) return;
      // Ne garder que les racines de la sélection (un enfant sélectionné avec son parent est déjà inclus).
      const sel = new Set(ids);
      const roots = ids.filter((id) => {
        let p = snap.tasks.find((t) => t.id === id)?.parentId ?? null;
        while (p) {
          if (sel.has(p)) return false;
          p = snap.tasks.find((t) => t.id === p)?.parentId ?? null;
        }
        return true;
      });
      const all = new Set<string>();
      for (const r of roots) for (const x of subtree(snap, r)) all.add(x);
      set({ clipboard: { tasks: snap.tasks.filter((t) => all.has(t.id)).map((t) => ({ ...t })), rootIds: roots } });
      toast.success(`${all.size} tâche${all.size > 1 ? "s" : ""} copiée${all.size > 1 ? "s" : ""}`);
    },

    pasteBranches: (targetParentId, afterOrder) => {
      const { clipboard, snap } = get();
      if (!clipboard || !snap) return [];
      const idMap = new Map(clipboard.tasks.map((t) => [t.id, newId()]));
      const siblings = snap.tasks.filter((t) => t.parentId === targetParentId).map((t) => t.order).sort((a, b) => a - b);
      const nextOrder = siblings.find((o) => o > afterOrder);
      const step = nextOrder === undefined ? 1 : (nextOrder - afterOrder) / (clipboard.rootIds.length + 1);
      const ops: Op[] = [];
      clipboard.rootIds.forEach((rid, i) => {
        const walk = (t: TaskDTO, parentId: string | null, order: number) => {
          ops.push({
            op: "task.create",
            task: {
              id: idMap.get(t.id)!,
              parentId,
              order,
              name: t.name,
              description: t.description,
              notes: t.notes,
              mode: t.mode,
              type: t.type,
              effortDriven: t.effortDriven,
              isMilestone: t.isMilestone,
              durationMin: t.durationMin,
              durationEstimated: t.durationEstimated,
              workMin: t.workMin,
              priority: t.priority,
            },
          });
          for (const c of clipboard.tasks.filter((x) => x.parentId === t.id).sort((a, b) => a.order - b.order)) walk(c, idMap.get(t.id)!, c.order);
        };
        const root = clipboard.tasks.find((t) => t.id === rid)!;
        walk(root, targetParentId, afterOrder + step * (i + 1));
      });
      // Dépendances internes à la branche copiée.
      for (const d of snap.dependencies) {
        if (idMap.has(d.predecessorId) && idMap.has(d.successorId)) {
          ops.push({ op: "dep.create", dep: { ...d, id: newId(), predecessorId: idMap.get(d.predecessorId)!, successorId: idMap.get(d.successorId)! } });
        }
      }
      get().dispatch(ops, { label: "Coller" });
      return clipboard.rootIds.map((r) => idMap.get(r)!);
    },

    can: (c) => get().caps.includes(c),
  };
});

/** Ordre à donner à une tâche insérée juste après `afterId` parmi ses frères. */
export function orderAfter(snap: ProjectSnapshot, parentId: string | null, afterId: string | null): number {
  const sib = snap.tasks.filter((t) => t.parentId === parentId).sort((a, b) => a.order - b.order);
  if (!afterId) return (sib[sib.length - 1]?.order ?? 0) + 1;
  const i = sib.findIndex((t) => t.id === afterId);
  const cur = sib[i];
  if (!cur) return (sib[sib.length - 1]?.order ?? 0) + 1;
  const next = sib[i + 1];
  return next ? (cur.order + next.order) / 2 : cur.order + 1;
}

export function orderBefore(snap: ProjectSnapshot, parentId: string | null, beforeId: string): number {
  const sib = snap.tasks.filter((t) => t.parentId === parentId).sort((a, b) => a.order - b.order);
  const i = sib.findIndex((t) => t.id === beforeId);
  const cur = sib[i]!;
  const prev = sib[i - 1];
  return prev ? (prev.order + cur.order) / 2 : cur.order - 1;
}
