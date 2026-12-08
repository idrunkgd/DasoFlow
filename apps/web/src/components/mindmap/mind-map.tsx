"use client";

import {
  Background,
  BackgroundVariant,
  getNodesBounds,
  getViewportForBounds,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  useViewport,
  type Edge,
  type Node,
  type NodeChange,
  type NodeMouseHandler,
} from "@xyflow/react";
import {
  Download,
  GitFork,
  Keyboard,
  Link2,
  ListTree,
  Maximize,
  Network,
  Orbit,
  Palette,
  Rows3,
  Search,
  ShoppingCart,
  Upload,
  Sparkles,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useUI } from "@/components/providers";
import { countDescendants, createChild, createPurchase, createSibling, deleteTasks, duplicate, duplicatePurchases, outdent, rename } from "@/lib/client/commands";
import { isLate } from "@/lib/client/fields";
import { isPurchaseNode, orderAfter, purchaseIdOf, purchaseNodeId, useProject } from "@/lib/client/store";
import { levelName, PURCHASE_STATUS, type ProjectSnapshot, type PurchaseDTO, type TaskDTO } from "@/lib/model";
import { formatMoney, purchaseTotalsByTask, summarizePurchases } from "@/lib/purchases";
import { importToOps, parseOutlineText } from "@/lib/interop";
import { subtree } from "@/lib/ops";
import { cn, formatDays, formatWall } from "@/lib/utils";
import { computeLayout, LABEL_LINE_H, LABEL_MAX_W, measureText, wrapLines, type MindLayout } from "./layout";
import { ICONS, MindNode, type IconKey, type MindNodeData } from "./mind-node";

const ROOT = "__root";
const PALETTE = ["#3434E8", "#0EA5E9", "#10B981", "#F59E0B", "#EF4444", "#8B5CF6", "#EC4899", "#14B8A6"];
const nodeTypes = { mind: MindNode };

function isTypingTarget(t: EventTarget | null) {
  const el = t as HTMLElement | null;
  return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT");
}

interface Visible {
  id: string;
  parentId: string | null;
  task: TaskDTO | null;
  purchase?: PurchaseDTO;
  depth: number;
  color: string;
}

function visibleTree(snap: ProjectSnapshot, withPurchases: boolean): Visible[] {
  const buys = new Map<string | null, PurchaseDTO[]>();
  if (withPurchases) {
    for (const p of snap.purchases) buys.set(p.taskId, [...(buys.get(p.taskId) ?? []), p]);
    for (const l of buys.values()) l.sort((a, b) => a.order - b.order);
  }
  const byParent = new Map<string | null, TaskDTO[]>();
  for (const t of snap.tasks) {
    const l = byParent.get(t.parentId) ?? [];
    l.push(t);
    byParent.set(t.parentId, l);
  }
  for (const l of byParent.values()) l.sort((a, b) => a.order - b.order);
  const mm = new Map(snap.mindmap.map((m) => [m.taskId, m]));
  const out: Visible[] = [{ id: ROOT, parentId: null, task: null, depth: 0, color: "var(--brand)" }];
  const walk = (pid: string | null, depth: number, inherited: string | null) => {
    (byParent.get(pid) ?? []).forEach((t, i) => {
      const color = mm.get(t.id)?.color ?? inherited ?? PALETTE[i % PALETTE.length]!;
      out.push({ id: t.id, parentId: pid ?? ROOT, task: t, depth, color });
      if (!mm.get(t.id)?.collapsed) walk(t.id, depth + 1, color);
    });
    // Les achats suivent les sous-tâches de leur « N+1 ».
    if (pid === null || !mm.get(pid)?.collapsed) {
      const parentColor = pid ? (out.find((v) => v.id === pid)?.color ?? "var(--brand)") : "#F59E0B";
      for (const p of buys.get(pid) ?? []) out.push({ id: purchaseNodeId(p.id), parentId: pid ?? ROOT, task: null, purchase: p, depth, color: parentColor });
    }
  };
  walk(null, 1, null);
  return out;
}

function MindMapInner() {
  const { locale } = useUI();
  const snap = useProject((s) => s.snap)!;
  const selection = useProject((s) => s.selection);
  const focusId = useProject((s) => s.focusId);
  const editingId = useProject((s) => s.editingId);
  const store = useProject;
  const rf = useReactFlow();
  const wrapRef = useRef<HTMLDivElement>(null);
  /**
   * Éditeur superposé au nœud : toujours monté et focusable, il reçoit la frappe dès la
   * création d'une tâche (sans attendre que React Flow ait mesuré le nouveau nœud).
   */
  const editorRef = useRef<HTMLInputElement>(null);
  const [editText, setEditText] = useState("");
  const openEditor = useCallback((initial: string, selectAll = false) => {
    setEditText(initial);
    const el = editorRef.current;
    if (!el) return;
    el.value = initial;
    el.focus();
    if (selectAll) el.select();
    else el.setSelectionRange(initial.length, initial.length);
  }, []);

  const [layout, setLayout] = useState<MindLayout>("horizontal");
  const [details, setDetails] = useState(false);
  const [showDeps, setShowDeps] = useState(false);
  const [showPurchases, setShowPurchases] = useState(true);
  const [query, setQuery] = useState("");
  const [positions, setPositions] = useState<Map<string, { x: number; y: number }>>(new Map());
  const [help, setHelp] = useState(false);
  const layoutSeq = useRef(0);
  const fitted = useRef(false);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("df_mindmap_prefs") ?? "{}") as { layout?: MindLayout; details?: boolean; deps?: boolean; purchases?: boolean };
      if (saved.purchases !== undefined) setShowPurchases(saved.purchases);
      if (saved.layout) setLayout(saved.layout);
      if (saved.details !== undefined) setDetails(saved.details);
      if (saved.deps !== undefined) setShowDeps(saved.deps);
    } catch {
      /* ignore */
    }
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem("df_mindmap_prefs", JSON.stringify({ layout, details, deps: showDeps, purchases: showPurchases }));
    } catch {
      /* ignore */
    }
  }, [layout, details, showDeps, showPurchases]);

  const visible = useMemo(() => visibleTree(snap, showPurchases), [snap, showPurchases]);
  const childCount = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of snap.tasks) if (t.parentId) m.set(t.parentId, (m.get(t.parentId) ?? 0) + 1);
    if (showPurchases) for (const p of snap.purchases) if (p.taskId) m.set(p.taskId, (m.get(p.taskId) ?? 0) + 1);
    return m;
  }, [snap.tasks, snap.purchases, showPurchases]);
  const currency = snap.project.currency;
  const purchaseTotals = useMemo(() => purchaseTotalsByTask(snap.tasks, snap.purchases), [snap.tasks, snap.purchases]);
  const purchaseSummary = useMemo(() => summarizePurchases(snap.purchases, snap.project.purchaseBudget), [snap.purchases, snap.project.purchaseBudget]);
  const mm = useMemo(() => new Map(snap.mindmap.map((m) => [m.taskId, m])), [snap.mindmap]);
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return new Set<string>();
    return new Set([
      ...snap.tasks.filter((t) => t.name.toLowerCase().includes(q) || t.wbs === q || String(t.num) === q).map((t) => t.id),
      ...snap.purchases.filter((p) => `${p.name} ${p.supplier} ${p.reference}`.toLowerCase().includes(q)).map((p) => purchaseNodeId(p.id)),
    ]);
  }, [query, snap.tasks, snap.purchases]);

  const rootTotal = () =>
    snap.project.purchaseBudget !== null
      ? `${formatMoney(purchaseSummary.total, currency, { compact: true })} / ${formatMoney(snap.project.purchaseBudget, currency, { compact: true })}`
      : formatMoney(purchaseSummary.total, currency, { compact: true });

  const sizeOf = useCallback(
    (v: Visible) => {
      if (v.purchase) {
        const wl = wrapLines(v.purchase.name || "Nouvel achat", 200, "500 12.5px 'DM Sans Variable', sans-serif");
        const w = wl.width + measureText(formatMoney(v.purchase.amount, currency), "600 12.5px 'DM Sans Variable', sans-serif") + 50;
        const extra = (wl.lines - 1) * LABEL_LINE_H;
        const sub = [v.purchase.date ?? "", v.purchase.supplier, v.purchase.reference, "Commandé"].join(" · ");
        return details ? { width: Math.max(w, measureText(sub, "400 10.5px 'DM Sans Variable', sans-serif") + 40), height: 46 + extra } : { width: w, height: 31 + extra };
      }
      const chip = details && purchaseTotals.get(v.task?.id ?? "") ? measureText(formatMoney(purchaseTotals.get(v.task!.id)!, currency, { compact: true })) + 30 : 0;
      if (!v.task) {
        const rootChip = details && snap.purchases.length ? measureText(rootTotal(), "600 11px 'DM Sans Variable', sans-serif") + 40 : 0;
        return { width: Math.max(140, measureText(snap.project.name, "600 14px 'DM Sans Variable', sans-serif") + 40 + rootChip), height: 40 };
      }
      const icon = mm.get(v.id)?.icon ? 18 : 0;
      const ms = v.task.isMilestone ? 16 : 0;
      // Libellé complet : retour à la ligne au-delà de LABEL_MAX_W, la hauteur du nœud suit le nombre de lignes.
      const wl = wrapLines(v.task.name || "Sans nom", LABEL_MAX_W);
      const late = isLate(v.task) ? 18 : 0;
      const base = wl.width + 26 + icon + ms + (v.task.critical && details ? 8 : 0) + late + chip;
      const labels = snap.taskLabels.some((l) => l.taskId === v.id) ? 8 : 0;
      const extra = (wl.lines - 1) * LABEL_LINE_H;
      return details ? { width: Math.max(base, 190 + measureText(levelName(snap.project.structure, v.task.outlineLevel), "500 10.5px 'DM Sans Variable', sans-serif") + 6), height: 50 + labels + extra } : { width: Math.max(base, 70), height: 31 + labels + extra };
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [details, mm, snap.project.name, snap.taskLabels, purchaseTotals, currency, snap.purchases, snap.project.structure],
  );

  // Mise en page automatique (asynchrone, les résultats obsolètes sont ignorés).
  const layoutKey = useMemo(
    () =>
      visible
        .map((v) => (v.purchase ? `${v.id}:${v.parentId}:${v.purchase.name}:${v.purchase.amount}:${details ? `${v.purchase.supplier}${v.purchase.reference}${v.purchase.date}` : ""}` : `${v.id}:${v.parentId}:${v.task?.name ?? ""}:${v.task?.isMilestone ? 1 : 0}:${details ? (purchaseTotals.get(v.id) ?? "") : ""}`))
        .join("|") + `|${layout}|${details}|${details ? `${purchaseSummary.total}|${snap.project.structure.levels.join(",")}` : ""}`,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [visible, layout, details, purchaseTotals, purchaseSummary.total, snap.project.structure],
  );
  useEffect(() => {
    const seq = ++layoutSeq.current;
    void computeLayout(
      visible.map((v) => ({ id: v.id, parentId: v.id === ROOT ? null : v.parentId, ...sizeOf(v) })),
      layout,
    ).then((pos) => {
      if (seq !== layoutSeq.current) return;
      setPositions(pos);
      if (!fitted.current) {
        fitted.current = true;
        requestAnimationFrame(() => rf.fitView({ padding: 0.15, duration: 0, maxZoom: 1 }));
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layoutKey]);

  // Mode contrôlé : on conserve les dimensions mesurées par React Flow (minimap, glisser-déposer, ajustement).
  const [measured, setMeasured] = useState<Map<string, { width: number; height: number }>>(new Map());
  const boxSelecting = useRef(false);
  const boxSet = useRef<Set<string>>(new Set());
  const onNodesChange = useCallback((changes: NodeChange[]) => {
    // Sélection au rectangle : React Flow propose des changements « select » que l'on reporte dans DasoFlow.
    if (boxSelecting.current) {
      const sels = changes.filter((c): c is Extract<NodeChange, { type: "select" }> => c.type === "select");
      if (sels.length) {
        for (const c of sels) {
          if (c.selected && c.id !== ROOT) boxSet.current.add(c.id);
          else boxSet.current.delete(c.id);
        }
        const ids = [...boxSet.current];
        useProject.getState().select(ids, ids[ids.length - 1] ?? null);
      }
    }
    const dims = changes.filter((c): c is Extract<NodeChange, { type: "dimensions" }> => c.type === "dimensions" && !!c.dimensions);
    if (!dims.length) return;
    setMeasured((prev) => {
      const next = new Map(prev);
      for (const c of dims) next.set(c.id, c.dimensions!);
      return next;
    });
  }, []);

  const sel = useMemo(() => new Set(selection), [selection]);
  const statusById = useMemo(() => new Map(snap.statuses.map((s) => [s.id, s])), [snap.statuses]);
  const resById = useMemo(() => new Map(snap.resources.map((r) => [r.id, r])), [snap.resources]);
  const labelById = useMemo(() => new Map(snap.labels.map((l) => [l.id, l])), [snap.labels]);

  const commit = useCallback((id: string, name: string, then?: "child" | "sibling") => {
    const s = store.getState();
    if (s.editingId !== id) return;
    s.setEditing(null);
    if (id === ROOT) return;
    if (isPurchaseNode(id)) {
      const pid = purchaseIdOf(id);
      const cur = s.snap!.purchases.find((p) => p.id === pid);
      if (cur && name.trim() !== cur.name) s.dispatch([{ op: "purchase.update", id: pid, patch: { name: name.trim() } }], { label: "Renommer l'achat" });
      wrapRef.current?.focus();
      return;
    }
    const old = s.snap!.tasks.find((t) => t.id === id)?.name ?? "";
    rename(id, name.trim() || old || "Nouvelle tâche");
    if (then === "child") {
      const nid = createChild(id);
      if (nid) {
        s.setEditing(nid);
        openEditor("");
        return;
      }
    }
    wrapRef.current?.focus();
  }, [store, openEditor]);
  const cancel = useCallback((id: string) => {
    const s = store.getState();
    s.setEditing(null);
    if (isPurchaseNode(id)) return wrapRef.current?.focus();
    const t = s.snap!.tasks.find((x) => x.id === id);
    // Une tâche créée puis abandonnée sans nom est retirée.
    if (t && !t.name && countDescendants([id]) === 0) deleteTasks([id]);
    wrapRef.current?.focus();
  }, [store]);
  const toggle = useCallback((id: string) => {
    const s = store.getState();
    const cur = s.snap!.mindmap.find((m) => m.taskId === id)?.collapsed ?? false;
    s.dispatch([{ op: "mindmap.update", taskId: id, patch: { collapsed: !cur } }], { label: cur ? "Déployer" : "Replier" });
  }, [store]);

  const nodes: Node[] = useMemo(
    () =>
      visible.map((v) => {
        if (v.purchase) {
          const p = v.purchase;
          const st = PURCHASE_STATUS.find((x) => x.v === p.status)!;
          const data: MindNodeData = {
            label: p.name,
            isRoot: false,
            depth: v.depth,
            color: v.color,
            icon: null,
            selected: sel.has(v.id),
            focused: focusId === v.id,
            editing: editingId === v.id,
            collapsed: false,
            childCount: 0,
            match: matches.has(v.id),
            details,
            isMilestone: false,
            critical: false,
            late: false,
            wbs: "",
            meta: {},
            layout,
            onToggle: toggle,
            purchase: {
              amount: formatMoney(p.amount, currency),
              supplier: p.supplier || undefined,
              reference: p.reference || undefined,
              date: p.date ? new Date(`${p.date}T12:00`).toLocaleDateString(locale === "en" ? "en-GB" : "fr-BE", { day: "2-digit", month: "2-digit", year: "2-digit" }) : undefined,
              status: { label: st.label, color: st.color },
              cancelled: p.status === "CANCELLED",
            },
          };
          return {
            id: v.id,
            type: "mind",
            position: positions.get(v.id) ?? positions.get(v.parentId ?? "") ?? { x: 0, y: 0 },
            measured: measured.get(v.id),
            initialWidth: sizeOf(v).width,
            initialHeight: sizeOf(v).height,
            data,
            selected: sel.has(v.id),
            draggable: store.getState().can("plan"),
            connectable: false,
          };
        }
        const t = v.task;
        const who = t ? snap.assignments.filter((a) => a.taskId === t.id).map((a) => resById.get(a.resourceId)?.initials ?? "?") : [];
        const status = t?.statusId ? statusById.get(t.statusId) : undefined;
        const data: MindNodeData = {
          label: t ? t.name : snap.project.name,
          isRoot: !t,
          depth: v.depth,
          color: v.color,
          icon: (t ? (mm.get(t.id)?.icon as IconKey | null) : null) ?? null,
          selected: sel.has(v.id),
          focused: focusId === v.id,
          editing: editingId === v.id,
          collapsed: !!(t && mm.get(t.id)?.collapsed),
          childCount: t ? (childCount.get(t.id) ?? 0) : 0,
          match: matches.has(v.id),
          details,
          isMilestone: !!t?.isMilestone,
          critical: !!t?.critical,
          late: !!t && isLate(t),
          wbs: t?.wbs ?? "",
          meta: t
            ? {
                kind: levelName(snap.project.structure, t.outlineLevel),
                duration: t.isSummary ? formatDays(t.computedDurationMin) : t.durationEstimated && !t.start ? undefined : formatDays(t.durationMin),
                dates: t.start ? `${formatWall(t.start, false, locale)} → ${formatWall(t.finish, false, locale)}` : undefined,
                who: who.slice(0, 3),
                status: status ? { name: status.name, color: status.color } : undefined,
                percent: t.isSummary ? t.rolledPercent : t.percentComplete,
                labels: snap.taskLabels.filter((l) => l.taskId === t.id).map((l) => labelById.get(l.labelId)!).filter(Boolean),
              }
            : {},
          layout,
          onToggle: toggle,
          purchasesTotal: details ? (t ? (purchaseTotals.get(t.id) ? formatMoney(purchaseTotals.get(t.id)!, currency, { compact: true }) : undefined) : snap.purchases.length || snap.project.purchaseBudget !== null ? rootTotal() : undefined) : undefined,
          overBudget: !t && details && purchaseSummary.overBudget,
        };
        return {
          id: v.id,
          type: "mind",
          position: positions.get(v.id) ?? positions.get(v.parentId ?? "") ?? { x: 0, y: 0 },
          measured: measured.get(v.id),
          initialWidth: sizeOf(v).width,
          initialHeight: sizeOf(v).height,
          data,
          selected: sel.has(v.id),
          draggable: v.id !== ROOT && store.getState().can("plan"),
          connectable: false,
        };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [visible, positions, measured, sizeOf, sel, focusId, editingId, details, layout, childCount, matches, mm, statusById, resById, labelById, snap, locale, toggle, store, purchaseTotals, purchaseSummary, currency],
  );

  const edges: Edge[] = useMemo(() => {
    const visibleIds = new Set(visible.map((v) => v.id));
    const tree: Edge[] = visible
      .filter((v) => v.id !== ROOT)
      .map((v) => ({
        id: `h-${v.id}`,
        source: v.parentId!,
        target: v.id,
        type: layout === "radial" ? "straight" : "default",
        style: v.purchase
          ? { stroke: v.color, strokeWidth: 1.2, opacity: 0.7, strokeDasharray: "3 3" }
          : { stroke: v.color, strokeWidth: v.depth === 1 ? 2.2 : 1.4, opacity: 0.75 },
        selectable: false,
      }));
    if (!showDeps) return tree;
    const deps: Edge[] = snap.dependencies
      .filter((d) => visibleIds.has(d.predecessorId) && visibleIds.has(d.successorId))
      .map((d) => ({
        id: `d-${d.id}`,
        source: d.predecessorId,
        target: d.successorId,
        type: "default",
        animated: true,
        label: d.type === "FS" && !d.lagMin ? undefined : d.type,
        labelStyle: { fontSize: 10, fill: "var(--text-muted)" },
        labelBgStyle: { fill: "var(--surface)" },
        style: { stroke: "var(--warning)", strokeDasharray: "4 3", strokeWidth: 1.2 },
        selectable: false,
        zIndex: 10,
      }));
    return [...tree, ...deps];
  }, [visible, layout, showDeps, snap.dependencies]);

  // ---- Navigation au clavier ----------------------------------------------------
  const focusNode = useCallback(
    (id: string | null, additive = false) => {
      if (!id) return;
      const s = store.getState();
      s.select(additive ? Array.from(new Set([...s.selection, id])) : [id], id);
      const p = positions.get(id);
      if (p) {
        const vp = rf.getViewport();
        const el = wrapRef.current!.getBoundingClientRect();
        const sx = p.x * vp.zoom + vp.x;
        const sy = p.y * vp.zoom + vp.y;
        if (sx < 40 || sy < 40 || sx > el.width - 200 || sy > el.height - 60) rf.setCenter(p.x + 60, p.y + 15, { zoom: vp.zoom, duration: 160 });
      }
    },
    [positions, rf, store],
  );

  // Un nœud nouvellement sélectionné (ex. achat créé au clavier) est ramené dans la vue dès que sa position est connue.
  const ensured = useRef<string | null>(null);
  useEffect(() => {
    if (!focusId || ensured.current === focusId) return;
    const p = positions.get(focusId);
    if (!p || !wrapRef.current) return;
    ensured.current = focusId;
    const vp = rf.getViewport();
    const el = wrapRef.current.getBoundingClientRect();
    const sx = p.x * vp.zoom + vp.x;
    const sy = p.y * vp.zoom + vp.y;
    if (sx < 20 || sy < 20 || sx > el.width - 240 || sy > el.height - 60) rf.setCenter(p.x + 80, p.y + 15, { zoom: vp.zoom, duration: 180 });
  }, [focusId, positions, rf]);

  const navigate = useCallback(
    (dir: "left" | "right" | "up" | "down", additive: boolean) => {
      const cur = store.getState().focusId ?? ROOT;
      const v = visible.find((x) => x.id === cur);
      if (!v) return focusNode(ROOT);
      const kids = visible.filter((x) => x.parentId === cur && x.id !== ROOT);
      const sibs = visible.filter((x) => x.parentId === v.parentId && x.id !== ROOT);
      const idx = sibs.findIndex((x) => x.id === cur);
      if (layout !== "radial") {
        const toParent = layout === "horizontal" ? "left" : "up";
        const toChild = layout === "horizontal" ? "right" : "down";
        const prev = layout === "horizontal" ? "up" : "left";
        if (dir === toParent) return focusNode(v.parentId ?? ROOT, additive);
        if (dir === toChild) {
          if (v.task && mm.get(v.id)?.collapsed) return toggle(v.id);
          return focusNode(kids[Math.floor((kids.length - 1) / 2)]?.id ?? kids[0]?.id ?? null, additive);
        }
        const target = dir === prev ? sibs[idx - 1] : sibs[idx + 1];
        return focusNode(target?.id ?? null, additive);
      }
      // Disposition radiale : navigation spatiale.
      const p = positions.get(cur);
      if (!p) return;
      let best: string | null = null;
      let bestScore = Infinity;
      for (const [id, q] of positions) {
        if (id === cur) continue;
        const dx = q.x - p.x;
        const dy = q.y - p.y;
        const ok = dir === "left" ? dx < -4 && Math.abs(dy) < Math.abs(dx) * 1.5 : dir === "right" ? dx > 4 && Math.abs(dy) < Math.abs(dx) * 1.5 : dir === "up" ? dy < -4 && Math.abs(dx) < Math.abs(dy) * 1.5 : dy > 4 && Math.abs(dx) < Math.abs(dy) * 1.5;
        if (!ok) continue;
        const score = Math.hypot(dx, dy);
        if (score < bestScore) {
          bestScore = score;
          best = id;
        }
      }
      focusNode(best, additive);
    },
    [visible, layout, positions, focusNode, mm, toggle, store],
  );

  // ---- Presse-papiers : copier des branches, coller une liste (Excel, Word, texte indenté) ----
  const lastCopied = useRef<string | null>(null);
  /** Tâche sous laquelle on colle / importe : la tâche sélectionnée (ou celle d'un achat), sinon la racine. */
  const targetParent = useCallback((): string | null => {
    const s = store.getState();
    const f = s.focusId;
    if (!f || f === ROOT) return null;
    if (isPurchaseNode(f)) return s.snap!.purchases.find((p) => p.id === purchaseIdOf(f))?.taskId ?? null;
    return f;
  }, [store]);

  const pasteText = useCallback(
    (text: string) => {
      const s = store.getState();
      if (!s.can("plan")) return;
      const parent = targetParent();
      if (s.clipboard && lastCopied.current !== null && text === lastCopied.current) {
        const created = s.pasteBranches(parent, orderAfter(s.snap!, parent, null) - 1);
        if (created.length) s.select(created, created[0]!);
        return;
      }
      const imp = parseOutlineText(text);
      if (!imp.tasks.length) return;
      if (imp.tasks.length > 2000) return void toast.error("Collage limité à 2 000 lignes : utilisez le bouton Importer pour un fichier plus grand");
      const ops = importToOps(s.snap!, imp, new Map(), parent);
      if (parent && mm.get(parent)?.collapsed) ops.push({ op: "mindmap.update", taskId: parent, patch: { collapsed: false } });
      if (!s.dispatch(ops, { label: `Coller ${imp.tasks.length} tâches` })) return;
      const roots = ops.filter((o): o is Extract<typeof o, { op: "task.create" }> => o.op === "task.create" && o.task.parentId === parent).map((o) => o.task.id);
      s.select(roots, roots[0] ?? null);
      const where = parent ? `sous « ${s.snap!.tasks.find((t) => t.id === parent)?.name ?? ""} »` : "au premier niveau";
      toast.success(`${imp.tasks.length} tâche${imp.tasks.length > 1 ? "s" : ""} ajoutée${imp.tasks.length > 1 ? "s" : ""} ${where} (Ctrl+Z pour annuler)`);
    },
    [store, targetParent, mm],
  );

  /**
   * Presse-papiers fiable dans tous les navigateurs (Safari compris) : au moment du raccourci,
   * le focus passe sur une zone de texte invisible ; le navigateur y copie ou y colle nativement.
   */
  const clipRef = useRef<HTMLTextAreaElement>(null);
  const outline = useCallback(
    (ids: string[]) => {
      const snap = store.getState().snap!;
      const lines: string[] = [];
      const walk = (id: string, depth: number) => {
        const t = snap.tasks.find((x) => x.id === id);
        if (!t) return;
        lines.push(`${"\t".repeat(depth)}${t.name}`);
        snap.tasks.filter((x) => x.parentId === id).sort((a, b) => a.order - b.order).forEach((c) => walk(c.id, depth + 1));
      };
      ids.forEach((id) => walk(id, 0));
      return lines.join("\n");
    },
    [store],
  );
  const backToMap = () => requestAnimationFrame(() => wrapRef.current?.focus({ preventScroll: true }));
  /** Ctrl/⌘ + C ou X : copie interne (fidèle) + texte indenté dans le presse-papiers du système. */
  const clipboardCopy = useCallback(
    (cut: boolean) => {
      const s = store.getState();
      const sel = s.selection.filter((x) => x !== ROOT && !isPurchaseNode(x));
      const ta = clipRef.current;
      if (!sel.length || !ta) return;
      s.copyBranches(sel);
      const text = outline(s.clipboard?.rootIds ?? sel);
      lastCopied.current = text;
      ta.value = text;
      ta.focus({ preventScroll: true });
      ta.select();
      // La copie native a lieu juste après l'événement clavier, sur ce texte sélectionné.
      setTimeout(() => {
        if (cut && s.can("plan")) deleteTasks(sel);
        backToMap();
      }, 0);
    },
    [store, outline],
  );
  /** Ctrl/⌘ + V : le collage natif arrive dans la zone invisible (voir onPaste ci-dessous). */
  const clipboardPaste = useCallback(() => {
    const ta = clipRef.current;
    if (!ta || !store.getState().can("plan")) return;
    ta.value = "";
    ta.focus({ preventScroll: true });
    // Si aucun collage n'arrive (presse-papiers vide ou refusé), on colle les branches copiées dans DasoFlow.
    setTimeout(() => {
      if (document.activeElement === ta) {
        const s = store.getState();
        if (s.clipboard) {
          const parent = targetParent();
          const created = s.pasteBranches(parent, orderAfter(s.snap!, parent, null) - 1);
          if (created.length) s.select(created, created[0]!);
        }
        backToMap();
      }
    }, 300);
  }, [store, targetParent]);

  const onKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (isTypingTarget(e.target)) return;
      const s = store.getState();
      const mod = e.metaKey || e.ctrlKey;
      const focus = s.focusId;
      const plan = s.can("plan");
      const focusPurchase = focus && isPurchaseNode(focus) ? s.snap!.purchases.find((p) => p.id === purchaseIdOf(focus)) ?? null : null;
      const realFocus = focus && focus !== ROOT && !focusPurchase ? focus : null;
      const selected = s.selection.filter((x) => x !== ROOT);
      const selectedTasks = selected.filter((x) => !isPurchaseNode(x));
      const selectedPurchases = selected.filter(isPurchaseNode).map(purchaseIdOf);
      const startEdit = (id: string | null, initial = "", selectAll = false) => {
        if (!id) return;
        s.setEditing(id);
        openEditor(initial, selectAll);
      };


      switch (true) {
        // Alt+A (⌥A) : nouvel achat rattaché à la tâche sélectionnée (son « N+1 »).
        case e.altKey && !mod && e.code === "KeyA": {
          e.preventDefault();
          if (!plan) return;
          if (!showPurchases) setShowPurchases(true);
          createPurchase(focusPurchase ? focusPurchase.taskId : realFocus);
          return;
        }
        case e.key === "Enter" && !mod && !!focusPurchase: {
          e.preventDefault();
          if (plan) createPurchase(focusPurchase!.taskId);
          return;
        }
        case e.key === "Tab" && !!focusPurchase: {
          e.preventDefault();
          toast.info("Un achat n'a pas de sous-éléments : sélectionnez une tâche pour lui ajouter un achat (Alt+A)");
          return;
        }
        case e.key === "Enter" && !mod: {
          e.preventDefault();
          if (!plan) return;
          const id = realFocus ? createSibling(realFocus) : createSibling(null);
          startEdit(id);
          return;
        }
        case e.key === "Tab" && !e.shiftKey: {
          e.preventDefault();
          if (!plan) return;
          const id = realFocus ? createChild(realFocus) : createSibling(null);
          startEdit(id);
          return;
        }
        case e.key === "Tab" && e.shiftKey: {
          e.preventDefault();
          if (plan && selectedTasks.length) outdent(selectedTasks);
          return;
        }
        case e.key === "F2": {
          e.preventDefault();
          if (focusPurchase && plan) startEdit(focus, focusPurchase.name, true);
          else if (realFocus && plan) startEdit(realFocus, s.snap!.tasks.find((t) => t.id === realFocus)?.name ?? "", true);
          return;
        }
        case e.key === "Delete" || e.key === "Backspace": {
          e.preventDefault();
          if (!plan || !selected.length) return;
          const n = countDescendants(selectedTasks);
          if (n > 0 && !window.confirm(`Supprimer ${selectedTasks.length} tâche(s) et ${n} sous-tâche(s) ?`)) return;
          deleteTasks(selected);
          return;
        }
        case mod && e.key.toLowerCase() === "z": {
          e.preventDefault();
          if (e.shiftKey) s.redo();
          else s.undo();
          return;
        }
        case mod && e.key.toLowerCase() === "y": {
          e.preventDefault();
          s.redo();
          return;
        }
        // Copier / couper / coller : la touche n'est pas annulée, le navigateur agit sur la zone de texte invisible.
        case mod && !e.altKey && (e.key.toLowerCase() === "c" || e.key.toLowerCase() === "x"): {
          clipboardCopy(e.key.toLowerCase() === "x");
          return;
        }
        case mod && !e.altKey && e.key.toLowerCase() === "v": {
          clipboardPaste();
          return;
        }
        case mod && e.key.toLowerCase() === "d": {
          e.preventDefault();
          if (plan && selectedTasks.length) duplicate(selectedTasks);
          if (plan && selectedPurchases.length) duplicatePurchases(selectedPurchases);
          return;
        }
        case mod && e.key.toLowerCase() === "a": {
          e.preventDefault();
          s.select(visible.filter((v) => v.id !== ROOT).map((v) => v.id), focus);
          return;
        }
        case mod && e.key.toLowerCase() === "f": {
          e.preventDefault();
          document.getElementById("mm-search")?.focus();
          return;
        }
        case e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "ArrowUp" || e.key === "ArrowDown": {
          e.preventDefault();
          navigate(e.key.slice(5).toLowerCase() as "left", e.shiftKey);
          return;
        }
        case e.key === "Escape": {
          s.select([], null);
          return;
        }
        case e.key === "." && mod: {
          e.preventDefault();
          if (realFocus) toggle(realFocus);
          return;
        }
        case e.key === " " && !mod: {
          // Espace maintenu + glisser : rectangle de sélection (géré par React Flow).
          e.preventDefault();
          return;
        }
        case e.key === "i" && mod: {
          e.preventDefault();
          if (focusPurchase) s.openPurchase(focusPurchase.id);
          else if (realFocus) s.openTask(realFocus);
          return;
        }
        case e.key.length === 1 && !mod && !e.altKey && !!(realFocus || focusPurchase) && plan: {
          // Saisie directe : commence l'édition comme dans XMind (le texte remplace le nom).
          // La touche n'est pas annulée : elle est saisie directement dans l'éditeur.
          startEdit(realFocus ?? focus, "");
          return;
        }
      }
    },
    [navigate, toggle, visible, store, openEditor, showPurchases, clipboardCopy, clipboardPaste],
  );

  const onNodeClick: NodeMouseHandler = useCallback(
    (e, node) => {
      const s = store.getState();
      if (e.shiftKey || e.metaKey || e.ctrlKey) {
        const has = s.selection.includes(node.id);
        s.select(has ? s.selection.filter((x) => x !== node.id) : [...s.selection, node.id], node.id);
      } else s.select([node.id], node.id);
      // Le panneau d'un achat ouvert suit la sélection.
      if (s.openPurchaseId && isPurchaseNode(node.id)) s.openPurchase(purchaseIdOf(node.id));
      wrapRef.current?.focus();
    },
    [store],
  );
  const onNodeDoubleClick: NodeMouseHandler = useCallback(
    (_e, node) => {
      const s = store.getState();
      if (isPurchaseNode(node.id)) {
        s.select([node.id], node.id);
        s.openPurchase(purchaseIdOf(node.id));
        return;
      }
      if (!s.can("plan") || node.id === ROOT) return;
      s.select([node.id], node.id);
      s.setEditing(node.id);
      openEditor(s.snap!.tasks.find((t) => t.id === node.id)?.name ?? "", true);
    },
    [store, openEditor],
  );

  // Import d'un fichier sous la tâche sélectionnée.
  const fileRef = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);
  const importFile = async (file: File | undefined) => {
    if (!file) return;
    const s = store.getState();
    const parent = targetParent();
    const fd = new FormData();
    fd.append("file", file);
    if (parent) fd.append("parentId", parent);
    setImporting(true);
    const r = await fetch(`/api/projects/${s.snap!.project.id}/import`, { method: "POST", body: fd });
    setImporting(false);
    if (fileRef.current) fileRef.current.value = "";
    const body = (await r.json().catch(() => ({}))) as { error?: string; snapshot?: ProjectSnapshot; imported?: number; warnings?: string[] };
    if (!r.ok || !body.snapshot) return void toast.error(body.error ?? "Import impossible");
    s.replaceSnapshot(body.snapshot);
    const where = parent ? `sous « ${body.snapshot.tasks.find((t) => t.id === parent)?.name ?? ""} »` : "au premier niveau";
    toast.success(`${body.imported} tâche${(body.imported ?? 0) > 1 ? "s" : ""} importée${(body.imported ?? 0) > 1 ? "s" : ""} ${where}`, {
      description: body.warnings?.length ? `${body.warnings.length} avertissement(s) : ${body.warnings.slice(0, 2).join(" · ")}` : undefined,
    });
  };

  // Glisser-déposer d'une branche sur une autre tâche : elle en devient la dernière sous-tâche.
  const [dragPreview, setDragPreview] = useState<Map<string, { x: number; y: number }> | null>(null);
  const onNodeDrag = useCallback((_e: unknown, node: Node) => {
    setDragPreview(new Map([[node.id, node.position]]));
  }, []);
  const onNodeDragStop = useCallback(
    (_e: unknown, node: Node) => {
      setDragPreview(null);
      const s = store.getState();
      const hit = rf.getIntersectingNodes(node).filter((n) => n.id !== node.id);
      let target = hit[0]?.id;
      if (!target) return; // retour à la position calculée
      // Déposer sur un achat revient à déposer sur sa tâche.
      if (isPurchaseNode(target)) target = s.snap!.purchases.find((p) => p.id === purchaseIdOf(target!))?.taskId ?? ROOT;
      const all = s.selection.includes(node.id) ? s.selection.filter((x) => x !== ROOT) : [node.id];
      const parentId = target === ROOT ? null : target;
      const purchaseMoves = all.filter(isPurchaseNode).map(purchaseIdOf);
      const moving = all.filter((x) => !isPurchaseNode(x));
      if (purchaseMoves.length && !moving.length) {
        s.dispatch(
          purchaseMoves.map((id) => ({ op: "purchase.update" as const, id, patch: { taskId: parentId } })),
          { label: "Rattacher l'achat" },
        );
        return;
      }
      for (const id of moving) {
        if (parentId && subtree(s.snap!, id).has(parentId)) {
          toast.error("Impossible de déplacer une branche dans sa propre descendance");
          return;
        }
      }
      let order = orderAfter(s.snap!, parentId, null);
      s.dispatch(
        [
          ...moving.map((id) => ({ op: "task.move" as const, id, parentId, order: order++ })),
          ...purchaseMoves.map((id) => ({ op: "purchase.update" as const, id, patch: { taskId: parentId } })),
        ],
        { label: "Déplacer la branche" },
      );
    },
    [rf, store],
  );

  const displayNodes = useMemo(() => (dragPreview ? nodes.map((n) => (dragPreview.has(n.id) ? { ...n, position: dragPreview.get(n.id)! } : n)) : nodes), [nodes, dragPreview]);

  // ---- Export ------------------------------------------------------------------
  const exportImage = async (kind: "png" | "svg" | "pdf") => {
    const { toPng, toSvg } = await import("html-to-image");
    const bounds = getNodesBounds(rf.getNodes());
    const pad = 40;
    const w = Math.min(8000, bounds.width + pad * 2);
    const h = Math.min(8000, bounds.height + pad * 2);
    const vp = getViewportForBounds(bounds, w, h, 0.2, 2, 0.05);
    const el = wrapRef.current!.querySelector<HTMLElement>(".react-flow__viewport")!;
    const bg = getComputedStyle(document.body).getPropertyValue("--bg") || "#fff";
    const opts = { backgroundColor: bg, width: w, height: h, style: { width: `${w}px`, height: `${h}px`, transform: `translate(${vp.x}px, ${vp.y}px) scale(${vp.zoom})` } };
    const name = `${snap.project.code}-mindmap`;
    if (kind === "svg") {
      const url = await toSvg(el, opts);
      return download(url, `${name}.svg`);
    }
    const url = await toPng(el, { ...opts, pixelRatio: 2 });
    if (kind === "png") return download(url, `${name}.png`);
    const { jsPDF } = await import("jspdf");
    const pdf = new jsPDF({ orientation: w >= h ? "landscape" : "portrait", unit: "px", format: [w, h] });
    pdf.addImage(url, "PNG", 0, 0, w, h);
    pdf.save(`${name}.pdf`);
  };

  const focusTask = snap.tasks.find((t) => t.id === focusId);
  const setColor = (c: string | null) => focusTask && store.getState().dispatch([{ op: "mindmap.update", taskId: focusTask.id, patch: { color: c } }]);
  const setIcon = (i: string | null) => focusTask && store.getState().dispatch([{ op: "mindmap.update", taskId: focusTask.id, patch: { icon: i } }]);
  const [paletteOpen, setPaletteOpen] = useState(false);

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="no-print view-toolbar shrink-0 flex items-center gap-1 px-2 border-b border-line bg-surface">
        <div className="flex items-center rounded-[var(--radius)] border border-line p-0.5 gap-0.5">
          <button className="btn-icon h-6 w-6" data-active={layout === "horizontal"} onClick={() => setLayout("horizontal")} title="Disposition horizontale">
            <GitFork className="size-3.5 -rotate-90" />
          </button>
          <button className="btn-icon h-6 w-6" data-active={layout === "vertical"} onClick={() => setLayout("vertical")} title="Disposition verticale (organigramme)">
            <Network className="size-3.5" />
          </button>
          <button className="btn-icon h-6 w-6" data-active={layout === "radial"} onClick={() => setLayout("radial")} title="Disposition radiale">
            <Orbit className="size-3.5" />
          </button>
        </div>
        <div className="w-px h-5 bg-line mx-1" />
        <button className="btn-ghost" data-active={details} onClick={() => setDetails((d) => !d)} title="Mode projet : WBS, durées, dates, responsables, statut">
          {details ? <Rows3 className="size-3.5" /> : <Sparkles className="size-3.5" />}
          {details ? "Mode projet" : "Brainstorming"}
        </button>
        <button className="btn-icon" data-active={showDeps} onClick={() => setShowDeps((d) => !d)} title="Afficher les dépendances (distinctes des liens hiérarchiques)">
          <Link2 className="size-3.5" />
        </button>
        <div className="w-px h-5 bg-line mx-1" />
        <button
          className="btn-ghost"
          disabled={!store.getState().can("plan")}
          onClick={() => {
            const s = store.getState();
            const f = s.focusId;
            const parent = !f || f === ROOT ? null : isPurchaseNode(f) ? (s.snap!.purchases.find((p) => p.id === purchaseIdOf(f))?.taskId ?? null) : f;
            setShowPurchases(true);
            createPurchase(parent);
          }}
          title="Ajouter un achat sous la tâche sélectionnée (Alt+A / ⌥A)"
        >
          <ShoppingCart className="size-3.5" /> Achat
        </button>
        <button className="btn-icon" data-active={showPurchases} onClick={() => setShowPurchases((v) => !v)} title={showPurchases ? "Masquer les achats" : `Afficher les achats (${snap.purchases.length})`} aria-label="Afficher les achats">
          <span className="text-[12px] font-semibold leading-none">€</span>
        </button>
        <div className="w-px h-5 bg-line mx-1" />
        <textarea
          ref={clipRef}
          aria-hidden
          tabIndex={-1}
          className="fixed -left-[9999px] top-0 w-px h-px opacity-0"
          onPaste={(e) => {
            e.preventDefault();
            const text = e.clipboardData.getData("text/plain");
            if (text.trim()) pasteText(text);
            else {
              const s = store.getState();
              if (s.clipboard) {
                const parent = targetParent();
                const created = s.pasteBranches(parent, orderAfter(s.snap!, parent, null) - 1);
                if (created.length) s.select(created, created[0]!);
              }
            }
            backToMap();
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") backToMap();
          }}
          readOnly={false}
          defaultValue=""
        />
        <input ref={fileRef} type="file" accept=".xlsx,.csv,.txt,.xml,.opml,.mm,.xmind" className="hidden" onChange={(e) => void importFile(e.target.files?.[0])} data-testid="mm-import-file" />
        <button
          className="btn-ghost"
          disabled={!store.getState().can("plan") || importing}
          onClick={() => fileRef.current?.click()}
          title="Importer des tâches (Excel, CSV, MS Project XML, OPML, FreeMind, XMind) sous la tâche sélectionnée. Astuce : vous pouvez aussi copier une liste depuis Excel ou Word et la coller ici (Ctrl+V)."
        >
          <Upload className="size-3.5" /> Importer
        </button>
        <div className="relative">
          <button className="btn-icon" disabled={!focusTask} onClick={() => setPaletteOpen((o) => !o)} title="Couleur et icône de la branche">
            <Palette className="size-3.5" />
          </button>
          {paletteOpen && focusTask && (
            <div className="absolute z-30 top-8 left-0 panel shadow-[var(--shadow-pop)] p-2 w-[210px] animate-in" onMouseLeave={() => setPaletteOpen(false)}>
              <p className="label">Couleur</p>
              <div className="flex flex-wrap gap-1 mb-2">
                {PALETTE.map((c) => (
                  <button key={c} className="size-5 rounded" style={{ background: c }} onClick={() => setColor(c)} aria-label={c} />
                ))}
                <button className="btn-ghost h-5 px-1 text-[11px]" onClick={() => setColor(null)}>
                  Auto
                </button>
              </div>
              <p className="label">Icône</p>
              <div className="flex flex-wrap gap-1">
                {(Object.keys(ICONS) as IconKey[]).map((k) => {
                  const I = ICONS[k];
                  return (
                    <button key={k} className="btn-icon h-6 w-6" onClick={() => setIcon(k)} aria-label={k}>
                      <I className="size-3.5" />
                    </button>
                  );
                })}
                <button className="btn-ghost h-6 px-1 text-[11px]" onClick={() => setIcon(null)}>
                  Aucune
                </button>
              </div>
            </div>
          )}
        </div>
        <div className="w-px h-5 bg-line mx-1" />
        <div className="relative">
          <Search className="size-3.5 absolute left-2 top-1/2 -translate-y-1/2 text-muted" />
          <input
            id="mm-search"
            className="input h-7 w-[200px] pl-7"
            placeholder="Rechercher (Ctrl+F)"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                const ids = [...matches];
                if (!ids.length) return;
                const cur = ids.indexOf(store.getState().focusId ?? "");
                const next = ids[(cur + 1) % ids.length]!;
                // Déplie les ancêtres repliés pour rendre le résultat visible.
                const ops = [];
                let p = snap.tasks.find((t) => t.id === next)?.parentId ?? null;
                while (p) {
                  if (mm.get(p)?.collapsed) ops.push({ op: "mindmap.update" as const, taskId: p, patch: { collapsed: false } });
                  p = snap.tasks.find((t) => t.id === p)?.parentId ?? null;
                }
                if (ops.length) store.getState().dispatch(ops, { undoable: false });
                focusNode(next);
              }
              if (e.key === "Escape") {
                setQuery("");
                wrapRef.current?.focus();
              }
            }}
          />
          {query && <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[10.5px] text-muted">{matches.size}</span>}
        </div>
        <div className="ml-auto flex items-center gap-0.5">
          <button className="btn-icon" onClick={() => rf.zoomOut({ duration: 120 })} title="Zoom arrière">
            <ZoomOut className="size-3.5" />
          </button>
          <button className="btn-icon" onClick={() => rf.zoomIn({ duration: 120 })} title="Zoom avant">
            <ZoomIn className="size-3.5" />
          </button>
          <button className="btn-icon" onClick={() => rf.fitView({ padding: 0.15, duration: 200 })} title="Ajuster à l'écran">
            <Maximize className="size-3.5" />
          </button>
          <div className="w-px h-5 bg-line mx-1" />
          <ExportMenu onExport={exportImage} />
          <button className="btn-icon" data-active={help} onClick={() => setHelp((h) => !h)} title="Raccourcis clavier">
            <Keyboard className="size-3.5" />
          </button>
        </div>
      </div>
      <div
        ref={wrapRef}
        tabIndex={0}
        onKeyDown={onKeyDown}
        className="flex-1 min-h-0 relative outline-none bg-bg"
        aria-label="Mind Map — utilisez Entrée, Tab et les flèches pour construire le WBS"
        data-mindmap-canvas
      >
        <ReactFlow
          nodes={displayNodes}
          edges={edges}
          nodeTypes={nodeTypes}
          onNodesChange={onNodesChange}
          onNodeClick={onNodeClick}
          onNodeDoubleClick={onNodeDoubleClick}
          onNodeDrag={onNodeDrag}
          onNodeDragStop={onNodeDragStop}
          onPaneClick={() => store.getState().select([], null)}
          // La sélection est pilotée par DasoFlow ; React Flow ne la modifie que pendant une sélection au rectangle.
          onSelectionStart={() => {
            boxSelecting.current = true;
            boxSet.current = new Set();
          }}
          onSelectionEnd={() => {
            setTimeout(() => (boxSelecting.current = false), 0);
            wrapRef.current?.focus({ preventScroll: true });
          }}
          // Glisser sur le fond : déplacer la carte. Espace maintenu + glisser : rectangle de sélection.
          panOnDrag={[0, 1, 2]}
          panActivationKeyCode={null}
          selectionOnDrag={false}
          selectionKeyCode="Space"
          multiSelectionKeyCode={["Meta", "Control", "Shift"]}
          deleteKeyCode={null}
          disableKeyboardA11y
          zoomOnDoubleClick={false}
          minZoom={0.1}
          maxZoom={2.5}
          proOptions={{ hideAttribution: true }}
          nodesFocusable={false}
          onlyRenderVisibleElements={visible.length > 400}
        >
          <Background variant={BackgroundVariant.Dots} gap={18} size={1} color="var(--border-strong)" />
          <MiniMap pannable zoomable className="!bg-surface !border !border-line !rounded-md" nodeColor={(n) => ((n.data as MindNodeData).isRoot ? "var(--ink)" : ((n.data as MindNodeData).color as string))} maskColor="rgb(0 0 0 / 0.06)" />
        </ReactFlow>
        <EditorOverlay
          inputRef={editorRef}
          editingId={editingId}
          position={editingId ? (positions.get(editingId) ?? positions.get(visible.find((v) => v.id === editingId)?.parentId ?? "") ?? null) : null}
          minWidth={editingId ? (() => {
            const v = visible.find((x) => x.id === editingId);
            return v ? sizeOf(v).width : 120;
          })() : 120}
          value={editText}
          onChange={setEditText}
          onCommit={(then) => editingId && commit(editingId, editText, then)}
          onCancel={() => editingId && cancel(editingId)}
        />
        {snap.tasks.length === 0 && (
          <div className="absolute inset-x-0 top-[58%] text-center text-muted pointer-events-none">
            Sélectionnez le projet puis appuyez sur <span className="kbd">Tab</span> pour créer la première tâche, ou collez une liste (<span className="kbd">Ctrl+V</span>).
          </div>
        )}
        {help && <ShortcutHelp onClose={() => setHelp(false)} />}
        <div className="absolute left-3 bottom-3 text-[11px] text-muted flex items-center gap-1.5 pointer-events-none">
          <ListTree className="size-3.5" />
          {snap.tasks.length} tâches{snap.purchases.length ? ` · ${snap.purchases.length} achats` : ""} · <span className="kbd">Entrée</span> sœur · <span className="kbd">Tab</span> enfant · <span className="kbd">Alt+A</span> achat · <span className="kbd">Ctrl+V</span> coller une liste · <span className="kbd">F2</span> renommer
        </div>
      </div>
    </div>
  );
}

function download(url: string, name: string) {
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
}

function ExportMenu({ onExport }: { onExport: (k: "png" | "svg" | "pdf") => Promise<void> }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button className="btn-ghost" onClick={() => setOpen((o) => !o)}>
        <Download className="size-3.5" /> Exporter
      </button>
      {open && (
        <div className="absolute right-0 top-8 z-30 panel shadow-[var(--shadow-pop)] p-1 w-36 animate-in" onMouseLeave={() => setOpen(false)}>
          {(["png", "svg", "pdf"] as const).map((k) => (
            <button
              key={k}
              className="btn-ghost w-full justify-start"
              onClick={() => {
                setOpen(false);
                void onExport(k).catch((e) => toast.error(`Export impossible : ${(e as Error).message}`));
              }}
            >
              {k.toUpperCase()}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function ShortcutHelp({ onClose }: { onClose: () => void }) {
  const rows: [string, string][] = [
    ["Entrée", "Créer une tâche sœur"],
    ["Tab", "Créer une sous-tâche"],
    ["Alt + A (⌥A)", "Ajouter un achat sous la tâche"],
    ["Entrée sur un achat", "Achat suivant (même tâche)"],
    ["Maj + Tab", "Remonter d'un niveau"],
    ["F2 ou saisie directe", "Renommer"],
    ["Suppr", "Supprimer (confirmation si sous-tâches)"],
    ["Ctrl/⌘ + Z / Maj + Z", "Annuler / rétablir"],
    ["Ctrl/⌘ + C / X / V", "Copier / couper / coller une branche"],
    ["Ctrl/⌘ + V (liste copiée)", "Coller une liste Excel / Word / texte indenté sous la tâche"],
    ["Ctrl/⌘ + D", "Dupliquer"],
    ["Ctrl/⌘ + .", "Replier / déployer"],
    ["Ctrl/⌘ + I, double-clic", "Ouvrir le détail (tâche ou achat)"],
    ["Flèches (Maj : ajouter)", "Naviguer entre les nœuds"],
    ["Glisser le fond", "Déplacer la carte"],
    ["Espace + glisser", "Sélectionner plusieurs nœuds (rectangle)"],
    ["Glisser un nœud sur un autre", "Changer de parent"],
    ["Échap", "Quitter l'édition / désélectionner"],
  ];
  return (
    <div className="absolute right-3 top-3 z-20 panel shadow-[var(--shadow-pop)] p-3 w-[300px] animate-in">
      <div className="flex items-center mb-2">
        <h3 className="font-semibold text-[12.5px]">Raccourcis du Mind Map</h3>
        <button className="btn-ghost h-6 ml-auto" onClick={onClose}>
          Fermer
        </button>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[12px]">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="font-mono text-[11px] text-fg-2 whitespace-nowrap">{k}</dt>
            <dd className="text-muted">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export function MindMap() {
  return (
    <ReactFlowProvider>
      <MindMapInner />
    </ReactFlowProvider>
  );
}

function EditorOverlay({
  inputRef,
  editingId,
  position,
  minWidth,
  value,
  onChange,
  onCommit,
  onCancel,
}: {
  inputRef: React.RefObject<HTMLInputElement | null>;
  editingId: string | null;
  position: { x: number; y: number } | null;
  minWidth: number;
  value: string;
  onChange: (v: string) => void;
  onCommit: (then?: "child") => void;
  onCancel: () => void;
}) {
  const vp = useViewport();
  const active = !!editingId && editingId !== ROOT;
  const style: React.CSSProperties = active && position
    ? {
        left: position.x * vp.zoom + vp.x,
        top: position.y * vp.zoom + vp.y,
        width: Math.max(minWidth, measureText(value) + 34) * vp.zoom,
        height: 31 * vp.zoom,
        fontSize: 13 * vp.zoom,
      }
    : { left: 0, top: 0, width: 1, height: 1, opacity: 0, pointerEvents: "none" };
  return (
    <input
      ref={inputRef}
      value={value}
      aria-label="Nom de la tâche"
      tabIndex={active ? 0 : -1}
      className={cn("absolute z-30 rounded-[7px] border-2 border-[var(--brand)] bg-surface px-2.5 font-medium text-fg outline-none shadow-[var(--shadow-pop)]", !active && "border-0 shadow-none")}
      style={style}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (!active) return;
        if (e.key === "Enter") {
          e.preventDefault();
          onCommit();
        } else if (e.key === "Tab") {
          e.preventDefault();
          onCommit(e.shiftKey ? undefined : "child");
        } else if (e.key === "Escape") {
          e.preventDefault();
          onCancel();
        }
      }}
      onBlur={() => active && onCommit()}
    />
  );
}
