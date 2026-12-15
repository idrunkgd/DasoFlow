"use client";

import { buildCalendars, formatLocal, parseLocal } from "@dasoflow/engine";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  CalendarClock,
  Columns3,
  Crosshair,
  Diamond,
  Filter,
  IndentDecrease,
  IndentIncrease,
  Link2,
  Link2Off,
  Plus,
  Printer,
  Loader2,
  Route,
  Spline,
  ScanLine,
  Trash2,
  Unlink,
} from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { exportGanttPdf, type PdfFormat } from "./gantt-pdf";
import { toast } from "sonner";
import { useUI } from "@/components/providers";
import { countDescendants, createSibling, deleteTasks, duplicate, indent, moveRows, moveVertical, outdent } from "@/lib/client/commands";
import { orderAfter, orderBefore, useProject } from "@/lib/client/store";
import { levelName, type TaskDTO } from "@/lib/model";
import { newId, type Op } from "@/lib/ops";
import { toCalendarDefs } from "@/lib/schedule";
import { cn } from "@/lib/utils";
import { COLUMN_BY_KEY, COLUMNS, DEFAULT_VISIBLE, type ColumnDef } from "./columns";
import { GHOST, Grid, HEADER_H, ROW_H, setGanttDensity, type ActiveCell } from "./grid";
import { clampPx, levelForPx, PX_PER_DAY, ZOOM_LABEL, ZOOMS, type Zoom } from "./scale";
import { GanttNavigator, ZOOM_SPANS } from "./navigator";
import { Timeline, type TimelineOptions } from "./timeline";
import { HoverTipLayer } from "./hover-tip";

interface ColumnPrefs {
  order: string[];
  visible: string[];
  widths: Record<string, number>;
}

const PREFS_KEY = "df_gantt_columns_v1";
/** Colonnes du mode simple : l'essentiel pour planifier. */
const SIMPLE_COLUMNS = ["name", "duration", "start", "finish", "resources", "percent"];

function loadPrefs<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v ? { ...fallback, ...(JSON.parse(v) as T) } : fallback;
  } catch {
    return fallback;
  }
}
function savePrefs(key: string, v: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* ignore */
  }
}

function isTyping(t: EventTarget | null) {
  const el = t as HTMLElement | null;
  return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT");
}

/** Minuscules sans accents, découpé en mots (filtre Nom : tous les mots doivent apparaître). */
function foldText(v: string) {
  return v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

/** Filtre ID : « 12 », « 12, 15 », « 40-60 », « >300 », « <20 ». */
function parseNumFilter(v: string): ((n: number) => boolean) | null {
  const parts = v.split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean);
  if (!parts.length) return null;
  const tests: ((n: number) => boolean)[] = [];
  for (const p of parts) {
    let m: RegExpExecArray | null;
    if ((m = /^(\d+)\s*-\s*(\d+)$/.exec(p))) {
      const a = Number(m[1]), b = Number(m[2]);
      tests.push((n) => n >= Math.min(a, b) && n <= Math.max(a, b));
    } else if ((m = /^([<>]=?)\s*(\d+)$/.exec(p))) {
      const op = m[1], x = Number(m[2]);
      tests.push((n) => (op === ">" ? n > x : op === ">=" ? n >= x : op === "<" ? n < x : n <= x));
    } else if (/^\d+$/.test(p)) {
      tests.push((n) => String(n).startsWith(p));
    }
  }
  return tests.length ? (n) => tests.some((f) => f(n)) : () => false;
}

export function Gantt({ withTimeline = true }: { withTimeline?: boolean }) {
  const { locale, expert } = useUI();
  const snap = useProject((s) => s.snap)!;
  const selectionArr = useProject((s) => s.selection);
  const filter = useProject((s) => s.filter);
  const setFilter = useProject((s) => s.setFilter);
  const caps = useProject((s) => s.caps);
  const store = useProject;
  const canPlan = caps.includes("plan");
  const canTrack = caps.includes("track");
  const selection = useMemo(() => new Set(selectionArr), [selectionArr]);

  const [cols, setCols] = useState<ColumnPrefs>({ order: COLUMNS.map((c) => c.key), visible: DEFAULT_VISIBLE, widths: {} });
  /** Zoom continu (pixels par jour) ; la graduation (jour, semaine…) en découle. */
  const [px, setPx] = useState<number>(PX_PER_DAY.week);
  const zoom: Zoom = levelForPx(px);
  /** Nombre de jours visibles (mis à jour par le navigateur), pour surligner le bouton actif. */
  const [visibleDays, setVisibleDays] = useState(0);
  const [opts, setOpts] = useState<TimelineOptions>({ critical: true, slack: false, links: true, baseline: false });
  /** Filtres saisis dans l'en-tête des colonnes ID et Nom. */
  const [colFilters, setColFilters] = useState<Record<string, string>>({});
  const [split, setSplit] = useState(620);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [active, setActive] = useState<ActiveCell | null>(null);
  const [editing, setEditing] = useState<{ cell: ActiveCell; seed: string | null } | null>(null);
  const [colMenu, setColMenu] = useState<{ x: number; y: number } | null>(null);
  const [onlyCriticalPref, setOnlyCritical] = useState(false);
  const prefsLoaded = useRef(false);

  const onlyCritical = expert && onlyCriticalPref;
  const pid = snap.project.id;
  useEffect(() => {
    const p = loadPrefs<ColumnPrefs>(PREFS_KEY, { order: COLUMNS.map((c) => c.key), visible: DEFAULT_VISIBLE, widths: {} });
    // Nouvelles colonnes ajoutées après l'enregistrement des préférences.
    for (const c of COLUMNS) if (!p.order.includes(c.key)) p.order.push(c.key);
    setCols(p);
    const v = loadPrefs(`df_gantt_view_${pid}`, { zoom: "week" as Zoom, px: 0, split: 620, collapsed: [] as string[], opts: { critical: true, slack: false, links: true, baseline: false } });
    setPx(clampPx(v.px || PX_PER_DAY[v.zoom] || PX_PER_DAY.week));
    setSplit(v.split);
    setCollapsed(new Set(v.collapsed));
    setOpts(v.opts);
    prefsLoaded.current = true;
  }, [pid]);
  useEffect(() => {
    if (prefsLoaded.current) savePrefs(PREFS_KEY, cols);
  }, [cols]);
  useEffect(() => {
    if (prefsLoaded.current) savePrefs(`df_gantt_view_${pid}`, { zoom, px, split, collapsed: [...collapsed], opts });
  }, [pid, zoom, px, split, collapsed, opts]);

  const calendar = useMemo(() => buildCalendars(toCalendarDefs(snap)).get(snap.project.calendarId)!, [snap.calendars, snap.project.calendarId]); // eslint-disable-line react-hooks/exhaustive-deps

  const childCount = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of snap.tasks) if (t.parentId) m.set(t.parentId, (m.get(t.parentId) ?? 0) + 1);
    return m;
  }, [snap.tasks]);

  // Lignes visibles : repli des récapitulatives et filtre texte (les ancêtres des résultats restent visibles).
  const rows = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const byId = new Map(snap.tasks.map((t) => [t.id, t]));
    const nameQ = foldText(colFilters.name ?? "").split(/\s+/).filter(Boolean);
    const numQ = parseNumFilter(colFilters.num ?? "");
    let keep: Set<string> | null = null;
    if (q || onlyCritical || nameQ.length || numQ) {
      keep = new Set();
      for (const t of snap.tasks) {
        const hit =
          (!q || t.name.toLowerCase().includes(q) || t.wbs.startsWith(q) || String(t.num) === q) &&
          (!onlyCritical || t.critical) &&
          (!nameQ.length || nameQ.every((w) => foldText(t.name).includes(w))) &&
          (!numQ || numQ(t.num));
        if (!hit) continue;
        let cur: TaskDTO | undefined = t;
        while (cur && !keep.has(cur.id)) {
          keep.add(cur.id);
          cur = cur.parentId ? byId.get(cur.parentId) : undefined;
        }
      }
    }
    const out: TaskDTO[] = [];
    let skipLevel = Infinity;
    for (const t of snap.tasks) {
      if (t.outlineLevel > skipLevel) continue;
      skipLevel = Infinity;
      if (keep && !keep.has(t.id)) continue;
      out.push(t);
      if (collapsed.has(t.id) && !keep) skipLevel = t.outlineLevel;
    }
    return out;
  }, [snap.tasks, collapsed, filter, onlyCritical, colFilters]);

  const colFiltered = Object.values(colFilters).some((v) => v.trim());
  const ghostEnabled = canPlan && !filter && !onlyCritical && !colFiltered;
  const rowCount = rows.length + (ghostEnabled ? 1 : 0);

  const leftRef = useRef<HTMLDivElement>(null);
  const rightRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const master = withTimeline ? rightRef : leftRef;
  const { size } = useUI();
  setGanttDensity(size);
  const virt = useVirtualizer({ count: rowCount, getScrollElement: () => master.current, estimateSize: () => ROW_H, overscan: 15, scrollMargin: HEADER_H });
  useEffect(() => virt.measure(), [size, virt]);
  const virtual = virt.getVirtualItems().map((v) => ({ index: v.index, start: v.start - HEADER_H }));
  const totalHeight = rowCount * ROW_H + 120;

  const syncing = useRef(false);
  const syncFrom = (src: "left" | "right") => () => {
    if (syncing.current) {
      syncing.current = false;
      return;
    }
    const a = src === "left" ? leftRef.current : rightRef.current;
    const b = src === "left" ? rightRef.current : leftRef.current;
    if (a && b && b.scrollTop !== a.scrollTop) {
      syncing.current = true;
      b.scrollTop = a.scrollTop;
    }
  };

  const visibleCols = useMemo(
    () =>
      (expert ? cols.order.filter((k) => cols.visible.includes(k)) : SIMPLE_COLUMNS)
        .map((k) => COLUMN_BY_KEY.get(k))
        .filter((c): c is ColumnDef => !!c)
        .map((c) => ({ ...c, width: cols.widths[c.key] ?? c.width })),
    [cols, expert],
  );
  // Mode simple : barres sans chemin critique, marges ni baseline.
  const effectiveOpts: TimelineOptions = expert ? opts : { critical: false, slack: false, links: true, baseline: false };

  const ctx = useMemo(() => ({ snap, locale, expert }), [snap, locale, expert]);

  const canEdit = useCallback(
    (col: ColumnDef, t: TaskDTO | null) => {
      if (!t) return col.key === "name" && ghostEnabled;
      if (!col.editor || !col.commit) return false;
      if (col.editable && !col.editable(t)) return false;
      return col.cap === "track" ? canTrack : canPlan;
    },
    [canPlan, canTrack, ghostEnabled],
  );

  // ---- Échelle de temps -------------------------------------------------------
  const { fromDay, toDay } = useMemo(() => {
    let lo = parseLocal(snap.project.startDate);
    let hi = lo + 60 * 1440;
    for (const t of snap.tasks) {
      if (t.start) lo = Math.min(lo, parseLocal(t.start));
      if (t.finish) hi = Math.max(hi, parseLocal(t.finish));
      if (t.lateFinish) hi = Math.max(hi, parseLocal(t.lateFinish));
    }
    const today = Math.floor(Date.now() / 86_400_000);
    // Marge fixe (indépendante du zoom) pour que zoomer ne déplace pas l'origine de la frise.
    return { fromDay: Math.min(Math.floor(lo / 1440), today) - 120, toDay: Math.max(Math.ceil(hi / 1440), today) + 240 };
  }, [snap.tasks, snap.project.startDate]);

  const scrollToDay = useCallback(
    (day: number) => {
      const el = rightRef.current;
      if (el) el.scrollLeft = Math.max(0, (day - fromDay) * px - 80);
    },
    [fromDay, px],
  );

  // ---- Zoom continu ---------------------------------------------------------------
  /** Jour à garder sous une position (x dans la zone visible) après un changement de zoom. */
  const pendingView = useRef<{ day: number; x: number } | null>(null);
  const pxRef = useRef(px);
  pxRef.current = px;
  /** Change le zoom en gardant le jour situé à `anchorX` (px dans la zone visible) au même endroit. */
  const zoomTo = useCallback(
    (nextPx: number, anchorX?: number, anchorDay?: number) => {
      const el = rightRef.current;
      const cur = pxRef.current;
      const n = clampPx(nextPx);
      if (!el) return setPx(n);
      const x = anchorX ?? el.clientWidth / 2;
      const day = anchorDay ?? fromDay + (el.scrollLeft + x) / cur;
      pendingView.current = { day, x };
      if (Math.abs(n - cur) < 1e-6) {
        el.scrollLeft = Math.max(0, (day - fromDay) * n - x);
        pendingView.current = null;
        return;
      }
      setPx(n);
    },
    [fromDay],
  );
  useLayoutEffect(() => {
    const v = pendingView.current;
    const el = rightRef.current;
    if (!v || !el) return;
    pendingView.current = null;
    el.scrollLeft = Math.max(0, (v.day - fromDay) * px - v.x);
  }, [px, fromDay]);
  /** Affiche `days` jours dans la largeur visible, à partir de `startDay` (par défaut : début actuel). */
  const showSpan = useCallback(
    (days: number, startDay?: number) => {
      const el = rightRef.current;
      if (!el) return;
      const sd = startDay ?? fromDay + el.scrollLeft / pxRef.current;
      zoomTo((el.clientWidth - 16) / days, 0, sd);
    },
    [fromDay, zoomTo],
  );
  // Ctrl/⌘ + molette (et pincement du pavé tactile) : zoom autour du pointeur.
  useEffect(() => {
    const el = rightRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const f = Math.min(2, Math.max(0.5, Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0035))));
      zoomTo(pxRef.current * f, e.clientX - r.left);
    };
    // Safari (macOS) : le pincement arrive en événements « gesture ».
    let g0 = 0;
    const onGestureStart = (e: Event) => {
      e.preventDefault();
      g0 = pxRef.current;
    };
    const onGestureChange = (e: Event) => {
      e.preventDefault();
      const ge = e as Event & { scale: number; clientX: number };
      const r = el.getBoundingClientRect();
      zoomTo(g0 * ge.scale, ge.clientX - r.left);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("gesturestart", onGestureStart);
    el.addEventListener("gesturechange", onGestureChange);
    return () => {
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("gesturestart", onGestureStart);
      el.removeEventListener("gesturechange", onGestureChange);
    };
  }, [zoomTo, withTimeline]);
  const firstScroll = useRef(false);
  useEffect(() => {
    if (firstScroll.current || !rightRef.current) return;
    firstScroll.current = true;
    scrollToDay(Math.floor(parseLocal(snap.project.startDate) / 1440));
  }, [scrollToDay, snap.project.startDate]);

  const fitProject = () => {
    const starts = snap.tasks.map((t) => t.start).filter(Boolean).map((v) => parseLocal(v!));
    const ends = snap.tasks.map((t) => t.finish).filter(Boolean).map((v) => parseLocal(v!));
    if (!starts.length) return;
    const first = Math.floor(Math.min(...starts) / 1440) - 2;
    showSpan(Math.max(...ends) / 1440 - first + 4, first);
  };

  // ---- Édition ------------------------------------------------------------------
  const rowIds = useMemo(() => [...rows.map((r) => r.id), ...(ghostEnabled ? [GHOST] : [])], [rows, ghostEnabled]);
  const colKeys = visibleCols.map((c) => c.key);

  const moveActive = useCallback(
    (dr: number, dc: number, from = active) => {
      if (!from) return;
      const r = Math.max(0, Math.min(rowIds.length - 1, rowIds.indexOf(from.row) + dr));
      const c = Math.max(0, Math.min(colKeys.length - 1, colKeys.indexOf(from.col) + dc));
      const next = { row: rowIds[r]!, col: colKeys[c]! };
      setActive(next);
      if (next.row !== GHOST) store.getState().select([next.row], next.row);
      virt.scrollToIndex(r, { align: "auto" });
    },
    [active, rowIds, colKeys, store, virt],
  );

  const commitCell = useCallback(
    (cell: ActiveCell, value: string, move: "down" | "right" | "left" | "none") => {
      setEditing(null);
      const col = COLUMN_BY_KEY.get(cell.col);
      if (cell.row === GHOST) {
        if (value.trim()) {
          const last = rows[rows.length - 1];
          const id = createSibling(last?.id ?? null, { name: value.trim() });
          if (id) {
            setActive({ row: GHOST, col: cell.col });
            requestAnimationFrame(() => virt.scrollToIndex(rowIds.length, { align: "auto" }));
          }
        }
        wrapRef.current?.focus();
        return;
      }
      const t = snap.tasks.find((x) => x.id === cell.row);
      if (t && col?.commit && (col.value?.(t, ctx) ?? "") !== value) {
        const r = col.commit(t, value, ctx);
        if (typeof r === "string") toast.error(r);
        else if (r.length) store.getState().dispatch(r, { label: `Modifier ${cell.col}` });
      }
      wrapRef.current?.focus();
      if (move === "down") moveActive(1, 0, cell);
      if (move === "right") moveActive(0, 1, cell);
      if (move === "left") moveActive(0, -1, cell);
    },
    [snap.tasks, ctx, rows, rowIds.length, moveActive, store, virt],
  );

  const startEdit = useCallback(
    (cell: ActiveCell, seed: string | null = null) => {
      const col = COLUMN_BY_KEY.get(cell.col);
      const t = cell.row === GHOST ? null : (snap.tasks.find((x) => x.id === cell.row) ?? null);
      if (!col || !canEdit(col, t)) return;
      if (col.editor === "checkbox" && t) {
        const r = col.commit!(t, "", ctx);
        if (typeof r !== "string") store.getState().dispatch(r);
        return;
      }
      setEditing({ cell, seed });
    },
    [snap.tasks, canEdit, ctx, store],
  );

  const [linkMode, setLinkMode] = useState(false);
  const [linkFrom, setLinkFrom] = useState<string | null>(null);
  useEffect(() => {
    if (!linkMode) setLinkFrom(null);
  }, [linkMode]);
  const linkRef = useRef<(from: string, to: string) => void>(() => {});

  /** Amène la barre d'une tâche dans la zone visible du planning (sélection depuis l'arborescence). */
  const revealBar = useCallback(
    (id: string) => {
      const el = rightRef.current;
      const t = snap.tasks.find((x) => x.id === id);
      if (!el || !t?.start) return;
      const x1 = (parseLocal(t.start) / 1440 - fromDay) * px;
      const x2 = t.finish ? (parseLocal(t.finish) / 1440 - fromDay) * px : x1;
      const left = el.scrollLeft;
      const right = left + el.clientWidth;
      if (x1 >= left + 8 && Math.min(x2, x1 + el.clientWidth - 120) <= right - 8) return;
      el.scrollTo({ left: Math.max(0, x1 - 80), behavior: "smooth" });
    },
    [snap.tasks, px, fromDay],
  );

  const onCellClick = useCallback(
    (cell: ActiveCell, e: React.MouseEvent, fromBar = false) => {
      wrapRef.current?.focus();
      const s = store.getState();
      // Mode liaison : l'arborescence de gauche fonctionne comme les barres (1er clic = source, 2e = successeur).
      if (linkMode && !fromBar && cell.row !== GHOST && s.can("plan")) {
        s.select([cell.row], cell.row);
        setActive({ row: cell.row, col: cell.col === "__row" ? "name" : cell.col });
        revealBar(cell.row);
        if (!linkFrom) return setLinkFrom(cell.row);
        if (linkFrom === cell.row) return setLinkFrom(null);
        linkRef.current(linkFrom, cell.row);
        setLinkFrom(cell.row);
        return;
      }
      if (cell.row === GHOST) {
        setActive({ row: GHOST, col: "name" });
        startEdit({ row: GHOST, col: "name" });
        return;
      }
      if (e.shiftKey && s.focusId) {
        const a = rowIds.indexOf(s.focusId);
        const b = rowIds.indexOf(cell.row);
        const [lo, hi] = a < b ? [a, b] : [b, a];
        s.select(rowIds.slice(lo, hi + 1).filter((x) => x !== GHOST), s.focusId);
      } else if (e.metaKey || e.ctrlKey) {
        s.select(s.selection.includes(cell.row) ? s.selection.filter((x) => x !== cell.row) : [...s.selection, cell.row], cell.row);
      } else {
        s.select([cell.row], cell.row);
      }
      if (cell.col !== "__row") setActive(cell);
      else setActive({ row: cell.row, col: "name" });
      // Panneau de modification ouvert : un simple clic sur une autre tâche l'affiche dans le panneau.
      if (s.openTaskId && s.openTaskId !== cell.row && !e.shiftKey && !e.metaKey && !e.ctrlKey) s.openTask(cell.row);
      if (!fromBar && !e.shiftKey && !e.metaKey && !e.ctrlKey) revealBar(cell.row);
    },
    [rowIds, store, startEdit, linkMode, linkFrom, revealBar],
  );

  /** Replier / déplier tout le projet à un niveau de la structure (Workpackage, Livrable, Tâche…). 0 = tout déplier. */
  const summaryLevels = useMemo(() => {
    const m = new Map<number, string[]>();
    for (const t of snap.tasks) if (t.isSummary) m.set(t.outlineLevel, [...(m.get(t.outlineLevel) ?? []), t.id]);
    return m;
  }, [snap.tasks]);
  const maxSummaryLevel = useMemo(() => Math.max(0, ...summaryLevels.keys()), [summaryLevels]);
  const showLevel = useCallback(
    (n: number) => setCollapsed(new Set(n === 0 ? [] : [...summaryLevels].filter(([lvl]) => lvl >= n).flatMap(([, ids]) => ids))),
    [summaryLevels],
  );
  const currentLevel = useMemo(() => {
    if (collapsed.size === 0) return 0;
    for (let n = 1; n <= maxSummaryLevel; n++) {
      const want = [...summaryLevels].filter(([lvl]) => lvl >= n).flatMap(([, ids]) => ids);
      if (want.length === collapsed.size && want.every((id) => collapsed.has(id))) return n;
    }
    return -1;
  }, [collapsed, summaryLevels, maxSummaryLevel]);
  const levelNames = snap.project.structure?.levels ?? [];
  const plural = (w: string) => (/[sx]$/i.test(w) ? w : `${w}s`);

  // Le panneau de modification suit aussi la ligne active au clavier (flèches).
  const activeRow = active?.row ?? null;
  useEffect(() => {
    const s = store.getState();
    if (activeRow && activeRow !== GHOST && s.openTaskId && s.openTaskId !== activeRow && s.snap?.tasks.some((t) => t.id === activeRow)) s.openTask(activeRow);
  }, [activeRow, store]);

  const toggle = useCallback((id: string) => {
    setCollapsed((c) => {
      const n = new Set(c);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }, []);

  const selectedIds = () => {
    const s = store.getState();
    return s.selection.length ? s.selection : active && active.row !== GHOST ? [active.row] : [];
  };

  const removeSelected = () => {
    const ids = selectedIds();
    if (!ids.length || !canPlan) return;
    const n = countDescendants(ids);
    if ((n > 0 || ids.length > 1) && !window.confirm(`Supprimer ${ids.length} tâche(s)${n ? ` et ${n} sous-tâche(s)` : ""} ?`)) return;
    deleteTasks(ids);
    setActive((a) => (a && ids.includes(a.row) ? null : a));
  };

  const linkSelected = () => {
    const ids = rows.filter((r) => selection.has(r.id)).map((r) => r.id);
    if (ids.length < 2) return toast.info("Sélectionnez au moins deux tâches à lier (Ctrl+clic)");
    const ops: Op[] = [];
    for (let i = 1; i < ids.length; i++) {
      if (!snap.dependencies.some((d) => d.predecessorId === ids[i - 1] && d.successorId === ids[i])) {
        ops.push({ op: "dep.create", dep: { id: newId(), predecessorId: ids[i - 1]!, successorId: ids[i]!, type: "FS", lagMin: 0 } });
      }
    }
    if (ops.length) store.getState().dispatch(ops, { label: "Lier les tâches" });
  };
  const unlinkSelected = () => {
    const ids = new Set(selectedIds());
    const ops: Op[] = snap.dependencies.filter((d) => ids.has(d.predecessorId) && ids.has(d.successorId)).map((d) => ({ op: "dep.delete" as const, id: d.id }));
    if (!ops.length && ids.size === 1) {
      const id = [...ids][0]!;
      ops.push(...snap.dependencies.filter((d) => d.successorId === id || d.predecessorId === id).map((d) => ({ op: "dep.delete" as const, id: d.id })));
    }
    if (ops.length) store.getState().dispatch(ops, { label: "Supprimer les liens" });
  };

  const insertTask = (milestone = false) => {
    const ref = active && active.row !== GHOST ? snap.tasks.find((t) => t.id === active.row) : rows[rows.length - 1];
    const id = newId();
    const parentId = ref?.parentId ?? null;
    const order = ref ? orderBefore(snap, parentId, ref.id) : orderAfter(snap, null, null);
    const ok = store.getState().dispatch(
      [{ op: "task.create", task: { id, parentId, order, name: milestone ? "Nouveau jalon" : "Nouvelle tâche", isMilestone: milestone, durationMin: milestone ? 0 : 480 } }],
      { label: milestone ? "Nouveau jalon" : "Nouvelle tâche" },
    );
    if (ok) {
      store.getState().select([id], id);
      const cell = { row: id, col: "name" };
      setActive(cell);
      requestAnimationFrame(() => startEdit(cell));
    }
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (isTyping(e.target) || editing) return;
    const mod = e.metaKey || e.ctrlKey;
    const s = store.getState();
    const digit = /^Digit([1-9])$/.exec(e.code);
    if (e.altKey && !mod && digit) {
      const n = Number(digit[1]);
      if (n <= maxSummaryLevel + 1) {
        e.preventDefault();
        showLevel(n === maxSummaryLevel + 1 ? 0 : n);
        return;
      }
    }
    if (!active && ["ArrowDown", "ArrowUp", "Enter"].includes(e.key) && rowIds.length) {
      e.preventDefault();
      setActive({ row: rowIds[0]!, col: "name" });
      return;
    }
    if (e.altKey && e.shiftKey && (e.key === "ArrowRight" || e.key === "ArrowLeft")) {
      e.preventDefault();
      if (canPlan) (e.key === "ArrowRight" ? indent : outdent)(selectedIds());
      return;
    }
    if (e.altKey && e.shiftKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      e.preventDefault();
      if (canPlan && active && active.row !== GHOST) moveVertical(active.row, e.key === "ArrowUp" ? -1 : 1);
      return;
    }
    switch (e.key) {
      case "ArrowDown":
      case "ArrowUp": {
        e.preventDefault();
        const dir = e.key === "ArrowDown" ? 1 : -1;
        if (e.shiftKey && active) {
          const i = rowIds.indexOf(active.row) + dir;
          const nid = rowIds[i];
          if (nid && nid !== GHOST) {
            s.select(Array.from(new Set([...s.selection, active.row, nid])), s.focusId);
            setActive({ ...active, row: nid });
            virt.scrollToIndex(i, { align: "auto" });
          }
          return;
        }
        moveActive(dir, 0);
        return;
      }
      case "ArrowRight":
        e.preventDefault();
        return moveActive(0, 1);
      case "ArrowLeft":
        e.preventDefault();
        return moveActive(0, -1);
      case "Tab":
        e.preventDefault();
        return moveActive(0, e.shiftKey ? -1 : 1);
      case "Home":
        e.preventDefault();
        return active && setActive({ ...active, col: colKeys[0]! });
      case "End":
        e.preventDefault();
        return active && setActive({ ...active, col: colKeys[colKeys.length - 1]! });
      case "Enter":
      case "F2":
        e.preventDefault();
        if (active) startEdit(active);
        return;
      case "Delete":
        e.preventDefault();
        return removeSelected();
      case "Insert":
        e.preventDefault();
        if (canPlan) insertTask();
        return;
      case "Escape":
        s.select([], null);
        return;
    }
    if (mod && e.key.toLowerCase() === "c") {
      e.preventDefault();
      const ids = selectedIds();
      if (ids.length) s.copyBranches(ids);
      return;
    }
    if (mod && e.key.toLowerCase() === "v") {
      e.preventDefault();
      if (!canPlan || !s.clipboard) return;
      const ref = active && active.row !== GHOST ? snap.tasks.find((t) => t.id === active.row) : rows[rows.length - 1];
      const created = s.pasteBranches(ref?.parentId ?? null, ref?.order ?? 0);
      if (created.length) s.select(created, created[0]!);
      return;
    }
    if (mod && e.key.toLowerCase() === "d") {
      e.preventDefault();
      if (canPlan) duplicate(selectedIds());
      return;
    }
    if (mod && e.key.toLowerCase() === "i") {
      e.preventDefault();
      if (active && active.row !== GHOST) s.openTask(active.row);
      return;
    }
    if (mod && e.key.toLowerCase() === "f") {
      e.preventDefault();
      document.getElementById("gantt-filter")?.focus();
      return;
    }
    if (e.key.length === 1 && !mod && !e.altKey && active) {
      const col = COLUMN_BY_KEY.get(active.col);
      if (col && col.editor && col.editor !== "select" && col.editor !== "checkbox" && col.editor !== "date") {
        e.preventDefault();
        startEdit(active, e.key);
      }
    }
  };

  // ---- Interactions graphiques ---------------------------------------------------
  const onMove = (id: string, days: number) => {
    const t = snap.tasks.find((x) => x.id === id)!;
    const shift = (w: string | null) => (w ? formatLocal(parseLocal(w) + days * 1440) : null);
    if (t.mode === "MANUAL") {
      store.getState().dispatch([{ op: "task.update", id, patch: { manualStart: shift(t.manualStart ?? t.start), manualFinish: shift(t.manualFinish ?? t.finish) } }], { label: "Déplacer" });
    } else {
      // Comme MS Project : déplacer une tâche automatique pose une contrainte « Début au plus tôt le ».
      store.getState().dispatch([{ op: "task.update", id, patch: { constraintType: "SNET", constraintDate: shift(t.start) } }], { label: "Déplacer" });
    }
  };
  const onResize = (id: string, newFinish: number) => {
    const t = snap.tasks.find((x) => x.id === id)!;
    if (!t.start) return;
    if (t.mode === "MANUAL") {
      store.getState().dispatch([{ op: "task.update", id, patch: { manualFinish: formatLocal(newFinish) } }], { label: "Durée" });
      return;
    }
    const f = calendar.prevWorkingEnd(newFinish + 1);
    const dur = Math.max(0, calendar.workingBetween(parseLocal(t.start), f));
    const rounded = Math.round(dur / 60) * 60;
    store.getState().dispatch([{ op: "task.work", id, field: "duration", value: rounded }], { label: "Durée" });
  };
  const onLink = (from: string, to: string) => {
    if (snap.dependencies.some((d) => d.predecessorId === from && d.successorId === to)) return toast.info("Ces tâches sont déjà liées");
    if (snap.dependencies.some((d) => d.predecessorId === to && d.successorId === from)) return toast.error("Lien impossible : l'autre tâche dépend déjà de celle-ci");
    store.getState().dispatch([{ op: "dep.create", dep: { id: newId(), predecessorId: from, successorId: to, type: "FS", lagMin: 0 } }], { label: "Lier" });
  };
  linkRef.current = onLink;
  const [pdfMenu, setPdfMenu] = useState<{ top: number; right: number } | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  useEffect(() => {
    if (!pdfMenu) return;
    const close = () => setPdfMenu(null);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", close);
    };
  }, [pdfMenu]);
  // Workpackages proposés à l'impression : éléments de niveau 1 (récapitulatifs), plus les tâches hors WP s'il y en a.
  const LOOSE = "__loose";
  const pdfGroups = useMemo(() => {
    const roots = snap.tasks.filter((t) => !t.parentId);
    const out = roots.filter((t) => t.isSummary).map((t) => ({ id: t.id, label: `${t.wbs} ${t.name || "Sans nom"}` }));
    if (roots.some((t) => !t.isSummary)) out.push({ id: LOOSE, label: `Tâches hors ${levelName(snap.project.structure, 1).toLowerCase()}` });
    return out;
  }, [snap.tasks, snap.project.structure]);
  const rootOf = useMemo(() => {
    const m = new Map<string, string>();
    let cur = "";
    for (const t of snap.tasks) {
      if (!t.parentId) cur = t.isSummary ? t.id : LOOSE;
      m.set(t.id, cur);
    }
    return m;
  }, [snap.tasks]);
  const [pdfWps, setPdfWps] = useState<Set<string> | null>(null);
  const [pdfPerWp, setPdfPerWp] = useState(false);
  const pdfAll = !pdfWps || pdfGroups.every((g) => pdfWps.has(g.id));
  const pdfNone = !!pdfWps && !pdfGroups.some((g) => pdfWps.has(g.id));
  const togglePdfWp = (id: string) =>
    setPdfWps((cur) => {
      const n = new Set(cur ?? pdfGroups.map((g) => g.id));
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const exportPdf = async (format: PdfFormat, mode: "download" | "print") => {
    setPdfMenu(null);
    setPdfBusy(true);
    try {
      const sel = pdfAll ? null : pdfWps!;
      const printed = sel ? rows.filter((t) => sel.has(rootOf.get(t.id) ?? LOOSE)) : rows;
      const breakBefore = pdfPerWp && pdfGroups.length > 1 ? new Set(printed.filter((t) => !t.parentId && t.isSummary).slice(1).map((t) => t.id)) : undefined;
      const scope = sel ? `${levelName(snap.project.structure, 1)}s : ${pdfGroups.filter((g) => sel.has(g.id)).map((g) => g.label).join(", ")}` : undefined;
      await exportGanttPdf({ project: snap.project, rows: printed, dependencies: snap.dependencies, critical: effectiveOpts.critical, format, locale, scope, breakBefore }, mode);
    } catch (err) {
      console.error(err);
      toast.error("L'export PDF a échoué");
    } finally {
      setPdfBusy(false);
    }
  };
  const onBarSelect = (id: string, e: React.MouseEvent) => onCellClick({ row: id, col: active?.col ?? "name" }, e, true);

  // ---- Séparateur redimensionnable -----------------------------------------------
  const startSplit = (e: React.PointerEvent) => {
    e.preventDefault();
    const x0 = e.clientX;
    const w0 = split;
    const move = (ev: PointerEvent) => setSplit(Math.max(180, Math.min(window.innerWidth - 240, w0 + ev.clientX - x0)));
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const [baseline, setBaseline] = useState<Map<string, { start: string | null; finish: string | null }> | null>(null);
  useEffect(() => {
    let alive = true;
    fetch(`/api/projects/${pid}/baselines?index=0`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { baselines: { index: number }[]; tasks: { taskId: string; start: string | null; finish: string | null }[] } | null) => {
        if (!alive || !d || !d.baselines.some((b) => b.index === 0)) return;
        setBaseline(new Map(d.tasks.map((t) => [t.taskId, { start: t.start, finish: t.finish }])));
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [pid]);
  const hasBaseline = !!baseline;
  const opt = (k: keyof TimelineOptions) => () => setOpts((o) => ({ ...o, [k]: !o[k] }));

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="no-print view-toolbar shrink-0 flex items-center gap-0.5 px-2 border-b border-line bg-surface overflow-x-auto scroll-thin">
        {canPlan && (
          <>
            <button className="btn-ghost" onClick={() => insertTask(false)} title="Insérer une tâche (Inser)">
              <Plus className="size-3.5" /> Tâche
            </button>
            <button className="btn-icon" onClick={() => insertTask(true)} title="Insérer un jalon">
              <Diamond className="size-3.5" />
            </button>
            <div className="w-px h-5 bg-line mx-1" />
            <button className="btn-icon" onClick={() => outdent(selectedIds())} title="Désindenter (Alt+Maj+←)">
              <IndentDecrease className="size-3.5" />
            </button>
            <button className="btn-icon" onClick={() => indent(selectedIds())} title="Indenter (Alt+Maj+→)">
              <IndentIncrease className="size-3.5" />
            </button>
            {withTimeline && (
              <button className="btn-ghost" data-active={linkMode} onClick={() => setLinkMode((v) => !v)} title="Mode liaison : cliquez sur une tâche (barre ou ligne de gauche) puis sur celle qui suit">
                <Spline className="size-3.5" /> Lier
              </button>
            )}
            <button className="btn-icon" onClick={linkSelected} title="Lier les tâches sélectionnées (Fin → Début)">
              <Link2 className="size-3.5" />
            </button>
            <button className="btn-icon" onClick={unlinkSelected} title="Supprimer les liens">
              <Unlink className="size-3.5" />
            </button>
            <button className="btn-icon" onClick={removeSelected} title="Supprimer (Suppr)">
              <Trash2 className="size-3.5" />
            </button>
            <div className="w-px h-5 bg-line mx-1" />
          </>
        )}
        <div className="relative">
          <Filter className="size-3.5 absolute left-2 top-1/2 -translate-y-1/2 text-muted" />
          <input id="gantt-filter" className="input h-[var(--h-btn)] w-[190px] pl-8" placeholder="Filtrer (Ctrl+F)" value={filter} onChange={(e) => setFilter(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setFilter("")} />
        </div>
        {maxSummaryLevel > 0 && (
          <div className="flex items-center rounded-[var(--radius)] border border-line p-0.5 gap-0.5 ml-1 shrink-0" role="group" aria-label="Niveau d'affichage">
            {Array.from({ length: maxSummaryLevel }, (_, i) => i + 1).map((n) => (
              <button
                key={n}
                className={`btn h-6 px-2 text-[11.5px] whitespace-nowrap ${currentLevel === n ? "bg-brand-soft text-brand" : "text-fg-2 hover:bg-surface-2"}`}
                aria-pressed={currentLevel === n}
                onClick={() => {
                  showLevel(n);
                  wrapRef.current?.focus();
                }}
                title={`Replier tout le projet au niveau ${plural(levelNames[n - 1] ?? `niveau ${n}`).toLowerCase()} (Alt+${n})`}
              >
                {plural(levelNames[n - 1] ?? `Niveau ${n}`)}
              </button>
            ))}
            <button
              className={`btn h-6 px-2 text-[11.5px] whitespace-nowrap ${currentLevel === 0 ? "bg-brand-soft text-brand" : "text-fg-2 hover:bg-surface-2"}`}
              aria-pressed={currentLevel === 0}
              onClick={() => {
                showLevel(0);
                wrapRef.current?.focus();
              }}
              title={`Tout déplier (Alt+${maxSummaryLevel + 1})`}
            >
              Tout
            </button>
          </div>
        )}
        {expert && (
          <>
            <button className="btn-icon" data-active={onlyCriticalPref} onClick={() => setOnlyCritical((v) => !v)} title="Afficher uniquement les tâches critiques">
              <Crosshair className="size-3.5" />
            </button>
            <div className="relative">
              <button className="btn-ghost" onClick={(e) => setColMenu(colMenu ? null : { x: e.currentTarget.offsetLeft, y: 34 })}>
                <Columns3 className="size-3.5" /> Colonnes
              </button>
            </div>
          </>
        )}
        {withTimeline && (
          <>
            <div className="w-px h-5 bg-line mx-1" />
            <div className="flex items-center rounded-[var(--radius)] border border-line p-0.5 gap-0.5">
              {(expert ? ZOOMS : (["day", "week", "month"] as Zoom[])).map((z) => (
                <button key={z} className={cn("btn h-[calc(var(--h-btn)-6px)] px-2.5", zoom === z ? "bg-brand-soft text-brand" : "text-fg-2 hover:bg-surface-2")} onClick={() => zoomTo(PX_PER_DAY[z])}>
                  {ZOOM_LABEL[z]}
                </button>
              ))}
            </div>
            <button className="btn-icon" onClick={fitProject} title="Ajuster au projet">
              <ScanLine className="size-3.5" />
            </button>
            <button className="btn-icon" onClick={() => scrollToDay(Math.floor(Date.now() / 86_400_000))} title="Aller à aujourd'hui">
              <CalendarClock className="size-3.5" />
            </button>
            {expert && (
              <>
            <div className="w-px h-5 bg-line mx-1" />
            <button className="btn-icon" data-active={opts.critical} onClick={opt("critical")} title="Chemin critique">
              <Route className="size-3.5" />
            </button>
            <button className="btn-ghost px-2" data-active={opts.slack} onClick={opt("slack")} title="Afficher les marges">
              <span className={cn(opts.slack && "text-brand")}>Marges</span>
            </button>
            <button className="btn-icon" data-active={opts.links} onClick={opt("links")} title="Afficher les liens">
              {opts.links ? <Link2 className="size-3.5" /> : <Link2Off className="size-3.5" />}
            </button>
            <button className="btn-ghost px-2" disabled={!hasBaseline} data-active={opts.baseline} onClick={opt("baseline")} title={hasBaseline ? "Afficher la baseline" : "Aucune baseline enregistrée"}>
              Baseline
            </button>
              </>
            )}
          </>
        )}
        <div className="ml-auto flex items-center gap-1">
          <span className="text-[11px] text-muted mr-1 tabular whitespace-nowrap">
            {rows.length} / {snap.tasks.length} tâches
          </span>
          <div className="relative">
            <button
              className="btn-ghost"
              data-active={!!pdfMenu}
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                setPdfMenu((v) => (v ? null : { top: r.bottom + 4, right: Math.max(8, window.innerWidth - r.right) }));
              }} title="Exporter le Gantt en PDF ou l'imprimer" aria-haspopup="menu" aria-expanded={!!pdfMenu}>
              {pdfBusy ? <Loader2 className="size-3.5 animate-spin" /> : <Printer className="size-3.5" />} PDF
            </button>
            {pdfMenu &&
              createPortal(
              <>
                <div className="fixed inset-0 z-[60]" onClick={() => setPdfMenu(null)} />
                <div
                  role="menu"
                  className="fixed z-[61] panel shadow-[var(--shadow-pop)] p-1 w-[290px] text-[12.5px] animate-in overflow-y-auto scroll-thin"
                  style={{ top: pdfMenu.top, right: pdfMenu.right, maxHeight: `calc(100vh - ${pdfMenu.top + 8}px)` }}
                >
                  {(
                    [
                      ["a3", "download", "Télécharger le PDF (A3 paysage)"],
                      ["a4", "download", "Télécharger le PDF (A4 paysage)"],
                      ["a3", "print", "Imprimer…"],
                    ] as const
                  ).map(([format, mode, label]) => (
                    <button key={label} role="menuitem" className="w-full text-left px-2.5 py-1.5 rounded-md hover:bg-surface-2 disabled:opacity-40 disabled:hover:bg-transparent" disabled={pdfNone} onClick={() => exportPdf(format, mode)}>
                      {label}
                    </button>
                  ))}
                  {pdfGroups.length > 0 && (
                    <div className="mt-1 pt-1.5 border-t border-line" role="group" aria-label="Workpackages à imprimer">
                      <div className="flex items-center gap-1 px-2.5 pb-1">
                        <span className="text-[11px] font-semibold uppercase tracking-wide text-muted flex-1">{levelName(snap.project.structure, 1)}s à imprimer</span>
                        <button className="btn-ghost h-6 px-1.5 text-[11.5px]" onClick={() => setPdfWps(null)}>
                          Tous
                        </button>
                        <button className="btn-ghost h-6 px-1.5 text-[11.5px]" onClick={() => setPdfWps(new Set())}>
                          Aucun
                        </button>
                      </div>
                      <div className="max-h-[220px] overflow-y-auto scroll-thin">
                        {pdfGroups.map((g) => (
                          <label key={g.id} className="flex items-center gap-2 px-2.5 py-1 rounded-md hover:bg-surface-2 cursor-pointer">
                            <input type="checkbox" className="accent-[var(--brand)]" checked={!pdfWps || pdfWps.has(g.id)} onChange={() => togglePdfWp(g.id)} />
                            <span className="truncate">{g.label}</span>
                          </label>
                        ))}
                      </div>
                      <label className="flex items-center gap-2 px-2.5 py-1.5 mt-0.5 border-t border-line cursor-pointer">
                        <input type="checkbox" className="accent-[var(--brand)]" checked={pdfPerWp} onChange={(e) => setPdfPerWp(e.target.checked)} />
                        <span>Un {levelName(snap.project.structure, 1).toLowerCase()} par page</span>
                      </label>
                      {pdfNone && <p className="px-2.5 pb-1 text-[11px] text-warning">Cochez au moins un élément.</p>}
                    </div>
                  )}
                  <p className="px-2.5 pt-1 pb-1.5 text-[11px] text-muted leading-snug">Les tâches repliées ou filtrées ne sont pas incluses. L&apos;échelle de temps s&apos;ajuste aux éléments imprimés.</p>
                </div>
              </>,
              document.body,
            )}
          </div>
        </div>
      </div>
      {colMenu && expert && (
        <div className="absolute z-40 panel shadow-[var(--shadow-pop)] p-2 w-[240px] max-h-[420px] overflow-y-auto scroll-thin animate-in" style={{ left: colMenu.x + 8, top: 128 }} onMouseLeave={() => setColMenu(null)}>
          <p className="label">Colonnes affichées (glisser les en-têtes pour réordonner)</p>
          {cols.order.map((k) => {
            const c = COLUMN_BY_KEY.get(k);
            if (!c) return null;
            return (
              <label key={k} className="flex items-center gap-2 h-6 text-[12px] cursor-pointer">
                <input
                  type="checkbox"
                  checked={cols.visible.includes(k)}
                  disabled={k === "name"}
                  onChange={(e) => setCols((p) => ({ ...p, visible: e.target.checked ? [...p.visible, k] : p.visible.filter((x) => x !== k) }))}
                />
                <ColumnLabel k={k} />
              </label>
            );
          })}
          <button className="btn-ghost w-full mt-1" onClick={() => setCols({ order: COLUMNS.map((c) => c.key), visible: DEFAULT_VISIBLE, widths: {} })}>
            Réinitialiser
          </button>
        </div>
      )}
      <div ref={wrapRef} tabIndex={0} onKeyDown={onKeyDown} className="flex-1 min-h-0 flex flex-col outline-none bg-surface">
      <div className="flex-1 min-h-0 flex">
        <div className="min-w-0 h-full border-r border-line" style={{ width: withTimeline ? split : "100%" }}>
          <Grid
            rows={rows}
            virtual={virtual}
            totalHeight={totalHeight}
            columns={visibleCols}
            ctx={ctx}
            active={active}
            editing={editing}
            selection={selection}
            collapsed={collapsed}
            childCount={childCount}
            canEdit={canEdit}
            onCellClick={onCellClick}
            onCellDoubleClick={(cell) => {
              const col = COLUMN_BY_KEY.get(cell.col);
              const t = snap.tasks.find((x) => x.id === cell.row) ?? null;
              if (col && canEdit(col, t)) startEdit(cell);
              else if (t) store.getState().openTask(t.id);
            }}
            onCommit={commitCell}
            onCancel={() => {
              setEditing(null);
              wrapRef.current?.focus();
            }}
            onToggle={toggle}
            onResizeColumn={(key, width) => setCols((p) => ({ ...p, widths: { ...p.widths, [key]: width } }))}
            onReorderColumn={(from, to) =>
              setCols((p) => {
                const order = p.order.filter((k) => k !== from);
                order.splice(order.indexOf(to), 0, from);
                return { ...p, order };
              })
            }
            onHeaderMenu={(key) => key !== "name" && setCols((p) => ({ ...p, visible: p.visible.filter((x) => x !== key) }))}
            scrollRef={leftRef}
            onScroll={syncFrom("left")}
            ghostEnabled={ghostEnabled}
            filters={colFilters}
            onFilter={(key, value) => setColFilters((f) => ({ ...f, [key]: value }))}
            rowDragEnabled={ghostEnabled}
            onMoveRows={(dragged, target, zone) => {
              const ids = selection.has(dragged) ? [...selection] : [dragged];
              const expanded = (childCount.get(target) ?? 0) > 0 && !collapsed.has(target);
              const err = moveRows(ids, target, zone, expanded);
              if (err) toast.error(err);
              wrapRef.current?.focus();
            }}
          />
          <HoverTipLayer />
        </div>
        {withTimeline && (
          <>
            <div className="no-print w-1 -ml-0.5 cursor-col-resize hover:bg-[var(--brand)]/40 z-10" onPointerDown={startSplit} role="separator" aria-orientation="vertical" />
            <div className="flex-1 min-w-0 h-full">
              <Timeline
                snap={snap}
                rows={rows}
                virtual={virtual}
                totalHeight={totalHeight}
                zoom={zoom}
                px={px}
                fromDay={fromDay}
                toDay={toDay}
                calendar={calendar}
                options={effectiveOpts}
                selection={selection}
                baseline={baseline}
                locale={locale}
                canPlan={canPlan}
                scrollRef={rightRef}
                onScroll={syncFrom("right")}
                onSelect={onBarSelect}
                onOpen={(id) => store.getState().openTask(id)}
                onMove={onMove}
                onResize={onResize}
                onLink={onLink}
                linkMode={linkMode && canPlan}
                linkFrom={linkFrom}
                onLinkFrom={setLinkFrom}
                onExitLinkMode={() => setLinkMode(false)}
                onDepUpdate={(id, patch) => store.getState().dispatch([{ op: "dep.update", id, patch }], { label: "Modifier le lien" })}
                onDepDelete={(id) => store.getState().dispatch([{ op: "dep.delete", id }], { label: "Supprimer le lien" })}
              />
            </div>
          </>
        )}
      </div>
      {withTimeline && (
        <div className="no-print h-9 shrink-0 border-t border-line flex bg-surface">
          <div className="shrink-0 flex items-center gap-1 px-2 border-r border-line overflow-hidden" style={{ width: split + 4 }}>
            <span className="text-[11px] text-muted mr-1 whitespace-nowrap" title="Ctrl/⌘ + molette ou pincement du pavé tactile pour zoomer">
              Afficher
            </span>
            {ZOOM_SPANS.map((z) => (
              <button
                key={z.label}
                className={cn("btn h-6 px-2 text-[11.5px]", Math.abs(visibleDays - z.days) / z.days < 0.04 ? "bg-brand-soft text-brand" : "text-fg-2 hover:bg-surface-2")}
                onClick={() => showSpan(z.days)}
                title={`Afficher ${z.title} dans la largeur de l'écran`}
              >
                {z.label}
              </button>
            ))}
            <button className="btn h-6 px-2 text-[11.5px] text-fg-2 hover:bg-surface-2" onClick={fitProject} title="Afficher tout le projet">
              Projet
            </button>
          </div>
          <div className="flex-1 min-w-0">
            <GanttNavigator
              scrollRef={rightRef}
              fromDay={fromDay}
              toDay={toDay}
              px={px}
              tasks={snap.tasks}
              locale={locale}
              onView={(startDay, days) => zoomTo((rightRef.current?.clientWidth ?? 800) / days, 0, startDay)}
              onVisibleDays={setVisibleDays}
            />
          </div>
        </div>
      )}
      </div>
    </div>
  );
}

function ColumnLabel({ k }: { k: string }) {
  const { t } = useUI();
  const c = COLUMN_BY_KEY.get(k);
  return <span>{c ? t(c.label) : k}</span>;
}
