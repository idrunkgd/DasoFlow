"use client";

import { formatLocal, parseLocal, type WorkCalendar } from "@dasoflow/engine";
import { useEffect, useMemo, useRef, useState } from "react";
import { describeDep } from "@/lib/deps";
import type { DependencyDTO } from "@/lib/model";
import type { ProjectSnapshot, TaskDTO } from "@/lib/model";
import { hideTip, moveTip, showTip } from "./hover-tip";
import { cn, formatDays, formatWall } from "@/lib/utils";
import { HEADER_H, ROW_H } from "./grid";
import { buildTicks, type Zoom } from "./scale";

export interface TimelineOptions {
  critical: boolean;
  slack: boolean;
  links: boolean;
  baseline: boolean;
}

interface Drag {
  id: string;
  kind: "move" | "resize" | "link";
  x0: number;
  y0: number;
  dx: number;
  pointer: { x: number; y: number };
}

export interface TimelineProps {
  snap: ProjectSnapshot;
  rows: TaskDTO[];
  virtual: { index: number; start: number }[];
  totalHeight: number;
  zoom: Zoom;
  /** Pixels par jour (zoom continu). */
  px: number;
  fromDay: number;
  toDay: number;
  calendar: WorkCalendar;
  options: TimelineOptions;
  selection: Set<string>;
  baseline: Map<string, { start: string | null; finish: string | null }> | null;
  locale: "fr" | "en";
  canPlan: boolean;
  scrollRef: React.RefObject<HTMLDivElement | null>;
  onScroll: () => void;
  onSelect: (id: string, e: React.MouseEvent) => void;
  onOpen: (id: string) => void;
  onMove: (id: string, dayDelta: number) => void;
  onResize: (id: string, newFinish: number) => void;
  onLink: (from: string, to: string) => void;
  /** Mode liaison : clic sur une tâche, puis sur la suivante. */
  linkMode: boolean;
  /** Tâche source du lien en cours (partagée avec l'arborescence de gauche). */
  linkFrom: string | null;
  onLinkFrom: (id: string | null) => void;
  onExitLinkMode: () => void;
  onDepUpdate: (id: string, patch: Partial<Pick<DependencyDTO, "type" | "lagMin">>) => void;
  onDepDelete: (id: string) => void;
}

const DEP_TYPES: { v: DependencyDTO["type"]; label: string }[] = [
  { v: "FS", label: "Fin → Début" },
  { v: "SS", label: "Début → Début" },
  { v: "FF", label: "Fin → Fin" },
  { v: "SF", label: "Début → Fin" },
];

const toMin = (w: string | null) => (w ? parseLocal(w) : null);

export function Timeline(p: TimelineProps) {
  const px = p.px;
  const width = (p.toDay - p.fromDay) * px;
  const origin = p.fromDay * 1440;
  const X = (m: number) => ((m - origin) / 1440) * px;
  const ticks = useMemo(() => buildTicks(p.zoom, p.fromDay, p.toDay, p.locale, px), [p.zoom, p.fromDay, p.toDay, p.locale, px]);
  const [drag, setDrag] = useState<Drag | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const linkFrom = p.linkFrom;
  const setLinkFrom = p.onLinkFrom;
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [pointer, setPointer] = useState<{ x: number; y: number } | null>(null);
  const [depMenu, setDepMenu] = useState<{ id: string; x: number; y: number } | null>(null);


  useEffect(() => {
    if (!p.linkMode && !depMenu) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      if (depMenu) setDepMenu(null);
      else if (linkFrom) setLinkFrom(null);
      else p.onExitLinkMode();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [p.linkMode, linkFrom, depMenu, p]);

  const localPoint = (e: { clientX: number; clientY: number }) => {
    const r = bodyRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  /** Clic sur une barre en mode liaison : 1er clic = source, 2e clic = lien, puis on enchaîne. */
  const linkClick = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setPointer(localPoint(e));
    if (!linkFrom) return setLinkFrom(id);
    if (linkFrom === id) return setLinkFrom(null);
    p.onLink(linkFrom, id);
    setLinkFrom(id);
  };

  const rowIndex = useMemo(() => new Map(p.rows.map((r, i) => [r.id, i])), [p.rows]);
  const visibleRange = useMemo(() => {
    const first = p.virtual[0]?.index ?? 0;
    const last = p.virtual[p.virtual.length - 1]?.index ?? 0;
    return [first, last] as const;
  }, [p.virtual]);

  const nonWorking = useMemo(() => {
    if (px < 3) return [];
    const out: number[] = [];
    for (let d = p.fromDay; d < p.toDay; d++) if (!p.calendar.isWorkingDay(d)) out.push(d);
    return out;
  }, [p.calendar, p.fromDay, p.toDay, px]);

  const now = new Date();
  const todayMin = parseLocal(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}T${String(now.getHours()).padStart(2, "0")}:00`);
  const statusDate = p.snap.project.statusDate ? toMin(p.snap.project.statusDate) : null;

  /** Tâche visée au relâchement : la barre sous le curseur, sinon la ligne du Gantt sous le curseur. */
  const linkTargetAt = (ev: { clientX: number; clientY: number }) => {
    const el = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>("[data-bar-id]");
    if (el?.dataset.barId) return el.dataset.barId;
    const r = bodyRef.current?.getBoundingClientRect();
    if (!r || ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom) return undefined;
    const row = p.rows[Math.floor((ev.clientY - r.top) / ROW_H)];
    return row && row.start ? row.id : undefined;
  };

  const startDrag = (t: TaskDTO, kind: Drag["kind"], e: React.PointerEvent) => {
    if (!p.canPlan || e.button !== 0 || p.linkMode) return;
    if (kind !== "link" && (t.isSummary || t.mode === "UNSCHEDULED")) return;
    hideTip();
    e.stopPropagation();
    e.preventDefault();
    const rect = bodyRef.current!.getBoundingClientRect();
    const d: Drag = { id: t.id, kind, x0: e.clientX, y0: e.clientY, dx: 0, pointer: { x: e.clientX - rect.left, y: e.clientY - rect.top } };
    setDrag(d);
    const move = (ev: PointerEvent) => {
      const r = bodyRef.current!.getBoundingClientRect();
      setDrag((cur) => (cur ? { ...cur, dx: ev.clientX - cur.x0, pointer: { x: ev.clientX - r.left, y: ev.clientY - r.top } } : cur));
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      const dx = ev.clientX - d.x0;
      setDrag(null);
      if (kind === "link") {
        const target = linkTargetAt(ev);
        if (target && target !== t.id) p.onLink(t.id, target);
        return;
      }
      const days = Math.round(dx / px);
      if (Math.abs(dx) < 3) return;
      if (kind === "move" && days !== 0) p.onMove(t.id, days);
      if (kind === "resize" && t.finish && t.start) {
        const f = toMin(t.finish)!;
        const nf = f + Math.round(dx / px) * 1440;
        p.onResize(t.id, Math.max(toMin(t.start)!, nf));
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const geom = (t: TaskDTO) => {
    const s = toMin(t.start);
    const f = toMin(t.finish);
    if (s === null || f === null) return null;
    let x1 = X(s);
    let x2 = X(f);
    if (drag?.id === t.id) {
      const dd = Math.round(drag.dx / px) * px;
      if (drag.kind === "move") {
        x1 += dd;
        x2 += dd;
      } else if (drag.kind === "resize") x2 = Math.max(x1 + 2, x2 + dd);
    }
    return { x1, x2 };
  };

  const links = useMemo(() => {
    if (!p.options.links) return [];
    const [a, b] = visibleRange;
    const out: { id: string; d: string; critical: boolean; pred: TaskDTO; succ: TaskDTO; type: DependencyDTO["type"]; lagMin: number }[] = [];
    for (const dep of p.snap.dependencies) {
      const i = rowIndex.get(dep.predecessorId);
      const j = rowIndex.get(dep.successorId);
      if (i === undefined || j === undefined) continue;
      if ((i < a - 30 && j < a - 30) || (i > b + 30 && j > b + 30)) continue;
      const pt = p.rows[i]!;
      const st = p.rows[j]!;
      const ps = toMin(pt.start);
      const pf = toMin(pt.finish);
      const ss = toMin(st.start);
      const sf = toMin(st.finish);
      if (ps === null || pf === null || ss === null || sf === null) continue;
      const y1 = i * ROW_H + ROW_H / 2;
      const y2 = j * ROW_H + ROW_H / 2;
      const fromEnd = dep.type === "FS" || dep.type === "FF";
      const toStart = dep.type === "FS" || dep.type === "SS";
      const x1 = fromEnd ? X(pf) + (pt.isMilestone ? 6 : 0) : X(ps) - (pt.isMilestone ? 6 : 0);
      const x2 = toStart ? X(ss) - (st.isMilestone ? 6 : 0) : X(sf) + (st.isMilestone ? 6 : 0);
      const mid = y2 > y1 ? y2 - ROW_H / 2 : y2 + ROW_H / 2;
      let d: string;
      if (dep.type === "FS") {
        d = x2 >= x1 + 10 ? `M${x1},${y1} H${x1 + 6} V${y2} H${x2}` : `M${x1},${y1} H${x1 + 6} V${mid} H${x2 - 8} V${y2} H${x2}`;
      } else if (dep.type === "SS") {
        d = `M${x1},${y1} H${Math.min(x1, x2) - 8} V${y2} H${x2}`;
      } else if (dep.type === "FF") {
        d = `M${x1},${y1} H${Math.max(x1, x2) + 8} V${y2} H${x2}`;
      } else {
        d = `M${x1},${y1} H${x1 - 8} V${mid} H${x2 + 8} V${y2} H${x2}`;
      }
      out.push({ id: dep.id, d, critical: p.options.critical && pt.critical && st.critical, pred: pt, succ: st, type: dep.type, lagMin: dep.lagMin });
    }
    return out;
  }, [p.options.links, p.options.critical, p.snap.dependencies, p.rows, rowIndex, visibleRange, X]);

  const bar = (t: TaskDTO, top: number) => {
    const g = geom(t);
    if (!g) return null;
    const { x1, x2 } = g;
    const crit = p.options.critical && t.critical;
    const selected = p.selection.has(t.id);
    const pct = t.isSummary ? t.rolledPercent : t.percentComplete;
    const resources = p.snap.assignments
      .filter((a) => a.taskId === t.id)
      .map((a) => {
        const r = p.snap.resources.find((x) => x.id === a.resourceId);
        return `${r?.name ?? "?"}${a.units !== 1 ? ` [${Math.round(a.units * 100)} %]` : ""}`;
      })
      .join(", ");
    const tip = (
      <div className="space-y-0.5">
        <div className="font-semibold">{t.name || "Sans nom"}</div>
        <div className="text-muted tabular">
          ID {t.num} · WBS {t.wbs}
          {pct > 0 ? ` · ${Math.round(pct)} %` : ""}
        </div>
        <div className="tabular">
          {formatWall(t.start, true, p.locale)} → {formatWall(t.finish, true, p.locale)}
        </div>
        <div className="text-fg-2">
          Durée : {formatDays(t.isSummary ? t.computedDurationMin : t.durationMin)}
          {t.totalSlackMin !== null ? ` · Marge totale : ${formatDays(t.totalSlackMin)}` : ""}
        </div>
        {resources && <div className="text-fg-2">{resources}</div>}
        {t.conflicts.map((c, i) => (
          <div key={i} className="text-warning">
            ⚠ {c}
          </div>
        ))}
      </div>
    );
    const base = p.baseline?.get(t.id);
    const bs = base ? toMin(base.start) : null;
    const bf = base ? toMin(base.finish) : null;
    const cy = top + ROW_H / 2;

    const isLinkSource = linkFrom === t.id;
    const isLinkTarget = p.linkMode && hoverId === t.id && !isLinkSource;
    const common = {
      "data-bar-id": t.id,
      className: cn(p.linkMode && "cursor-crosshair"),
      onClick: (e: React.MouseEvent) => {
        hideTip();
        if (p.linkMode) linkClick(t.id, e);
        else p.onSelect(t.id, e);
      },
      onDoubleClick: () => !p.linkMode && p.onOpen(t.id),
      onPointerEnter: (e: React.PointerEvent) => {
        if (p.linkMode) setHoverId(t.id);
        if (!drag) showTip(e, tip);
      },
      onPointerMove: (e: React.PointerEvent) => (drag ? hideTip() : moveTip(e)),
      onPointerLeave: () => {
        hideTip();
        if (p.linkMode) setHoverId((h) => (h === t.id ? null : h));
      },
    };
    const highlight = (isLinkSource || isLinkTarget) && (
      <rect
        x={(t.isMilestone ? x1 - 9 : x1) - 3}
        y={cy - 11}
        width={(t.isMilestone ? 18 : Math.max(3, x2 - x1)) + 6}
        height={22}
        rx={5}
        fill="none"
        stroke="var(--brand)"
        strokeWidth={2}
        strokeDasharray={isLinkTarget ? "4 2" : undefined}
        pointerEvents="none"
      />
    );

    return (
      <g key={t.id} className="group">
        {highlight}
        {p.options.baseline && bs !== null && bf !== null && (
          <rect x={X(bs)} y={cy + 5} width={Math.max(2, X(bf) - X(bs))} height={3} rx={1} fill="var(--bar-baseline)" />
        )}
        {p.options.slack && !t.isSummary && t.lateFinish && t.totalSlackMin !== null && t.totalSlackMin > 0 && (
          <line x1={x2} x2={X(toMin(t.lateFinish)!)} y1={cy} y2={cy} stroke="var(--text-muted)" strokeWidth={1} strokeDasharray="2 2" />
        )}
        {t.isMilestone ? (
          <g {...common} className={cn(p.linkMode ? "cursor-crosshair" : p.canPlan && "cursor-grab")} onPointerDown={(e) => startDrag(t, "move", e)}>
            <rect
              x={x1 - 6}
              y={cy - 6}
              width={12}
              height={12}
              transform={`rotate(45 ${x1} ${cy})`}
              fill={crit ? "var(--bar-critical)" : "var(--bar-summary)"}
              stroke={selected ? "var(--brand)" : "none"}
              strokeWidth={2}
            />
            <text x={x1 + 11} y={cy + 4} className="fill-[var(--text-2)] text-[10.5px]">
              {formatWall(t.finish, false, p.locale)}
            </text>
          </g>
        ) : t.isSummary ? (
          <g {...common}>
            <path
              d={`M${x1},${cy - 5} H${x2} V${cy + 3} L${x2 - 5},${cy - 1} H${x1 + 5} L${x1},${cy + 3} Z`}
              fill={crit ? "var(--bar-critical)" : "var(--bar-summary)"}
              opacity={0.92}
            />
            {pct > 0 && <rect x={x1} y={cy - 5} width={Math.max(0, ((x2 - x1) * pct) / 100)} height={2.5} fill="var(--success)" />}
            {selected && <rect x={x1 - 1} y={cy - 7} width={x2 - x1 + 2} height={12} fill="none" stroke="var(--brand)" strokeWidth={1.5} rx={2} />}
          </g>
        ) : (
          <g {...common}>
            <rect
              x={x1}
              y={cy - 7}
              width={Math.max(3, x2 - x1)}
              height={14}
              rx={3}
              fill={t.mode === "MANUAL" ? "var(--bar-manual)" : crit ? "var(--bar-critical)" : "var(--bar)"}
              opacity={t.mode === "MANUAL" ? 0.75 : 1}
              stroke={selected ? "var(--text)" : "none"}
              strokeWidth={1.5}
              className={cn(p.linkMode ? "cursor-crosshair" : p.canPlan && "cursor-grab")}
              onPointerDown={(e) => startDrag(t, "move", e)}
            />
            {pct > 0 && (
              <rect
                x={x1}
                y={cy - 2}
                width={Math.max(0, ((x2 - x1) * pct) / 100)}
                height={4}
                rx={1}
                fill={crit ? "var(--bar-critical-progress)" : "var(--bar-progress)"}
                pointerEvents="none"
              />
            )}
            {p.canPlan && !p.linkMode && (
              <>
                <rect x={x2 - 4} y={cy - 7} width={6} height={14} fill="transparent" className="cursor-ew-resize" onPointerDown={(e) => startDrag(t, "resize", e)} />
                <circle cx={x2 + 8} cy={cy} r={4.5} className="opacity-0 group-hover:opacity-100 transition-opacity cursor-crosshair" fill="var(--surface)" stroke="var(--brand)" strokeWidth={1.5} onPointerDown={(e) => startDrag(t, "link", e)}>
                  <title>Glisser vers une autre tâche pour la lier (elle commencera après celle-ci)</title>
                </circle>
              </>
            )}
            {resources && (
              <text x={x2 + 16} y={cy + 4} className="fill-[var(--text-2)] text-[10.5px] pointer-events-none">
                {resources}
              </text>
            )}
          </g>
        )}
      </g>
    );
  };

  const dragLine = drag?.kind === "link" ? (() => {
    const i = rowIndex.get(drag.id);
    const t = i !== undefined ? p.rows[i] : undefined;
    const g = t && geom(t);
    if (!g || i === undefined) return null;
    const ti = Math.floor(drag.pointer.y / ROW_H);
    const target = p.rows[ti];
    const ok = target && target.id !== drag.id && target.start;
    return (
      <g pointerEvents="none">
        {ok && <rect x={0} y={ti * ROW_H} width={width} height={ROW_H} fill="var(--brand)" opacity={0.08} />}
        <line x1={g.x2 + 8} y1={i * ROW_H + ROW_H / 2} x2={drag.pointer.x} y2={drag.pointer.y} stroke="var(--brand)" strokeWidth={1.5} strokeDasharray="4 3" />
        <circle cx={drag.pointer.x} cy={drag.pointer.y} r={3} fill="var(--brand)" />
      </g>
    );
  })() : null;

  const linkLine = p.linkMode && linkFrom && pointer ? (() => {
    const i = rowIndex.get(linkFrom);
    const t = i !== undefined ? p.rows[i] : undefined;
    const g = t && geom(t);
    if (!g || i === undefined) return null;
    return <line x1={t!.isMilestone ? g.x1 + 8 : g.x2} y1={i * ROW_H + ROW_H / 2} x2={pointer.x} y2={pointer.y} stroke="var(--brand)" strokeWidth={1.5} strokeDasharray="4 3" pointerEvents="none" />;
  })() : null;

  const menuDep = depMenu ? p.snap.dependencies.find((d) => d.id === depMenu.id) : undefined;
  const nameOf = (id: string) => p.snap.tasks.find((t) => t.id === id)?.name ?? "?";

  return (
    <div ref={p.scrollRef} onScroll={p.onScroll} className="h-full overflow-auto scroll-thin relative" aria-label="Diagramme de Gantt">
      <div style={{ width }}>
        <div className="sticky top-0 z-20 bg-surface border-b border-line select-none" style={{ height: HEADER_H, width }}>
          <div className="relative h-[22px] border-b border-line/70">
            {ticks.top.map((tk) => (
              <div key={`t${tk.x}`} className="absolute top-0 h-full border-r border-line/70 px-1.5 text-[11px] font-medium text-fg-2 flex items-center overflow-hidden whitespace-nowrap" style={{ left: tk.x, width: tk.w }}>
                {tk.label}
              </div>
            ))}
          </div>
          <div className="relative h-[21px]">
            {ticks.bottom.map((tk) => (
              <div key={`b${tk.x}`} className="absolute top-0 h-full border-r border-line/50 text-[10.5px] text-muted flex items-center justify-center overflow-hidden whitespace-nowrap" style={{ left: tk.x, width: tk.w }}>
                {tk.w > 18 ? tk.label : ""}
              </div>
            ))}
          </div>
        </div>
        {p.linkMode && (
          <div className="sticky left-0 z-20 h-0 no-print">
            <div className="absolute left-2 top-2 panel px-3 py-1.5 text-[12px] shadow-[var(--shadow-pop)] flex items-center gap-2 whitespace-nowrap" style={{ width: "max-content" }}>
              <span className="size-2 rounded-full bg-[var(--brand)] animate-pulse" />
              {linkFrom ? (
                <span>
                  Cliquez sur la tâche qui suit <b>{nameOf(linkFrom)}</b> · Échap pour annuler
                </span>
              ) : (
                <span>Mode liaison : cliquez sur la première tâche, puis sur celle qui suit · Échap pour quitter</span>
              )}
            </div>
          </div>
        )}
        <div
          ref={bodyRef}
          className={cn("relative", p.linkMode && "cursor-crosshair")}
          style={{ height: p.totalHeight, width }}
          onPointerMove={p.linkMode && linkFrom ? (e) => setPointer(localPoint(e)) : undefined}
          onClick={p.linkMode ? () => setLinkFrom(null) : undefined}
        >
          {nonWorking.map((d) => (
            <div key={d} className="absolute top-0 bottom-0 bg-[var(--nonworking)]" style={{ left: (d - p.fromDay) * px, width: px }} />
          ))}
          {p.virtual.map((v) => (
            <div
              key={v.index}
              className={cn("absolute left-0 right-0 border-b border-line/40", p.rows[v.index] && p.selection.has(p.rows[v.index]!.id) ? "bg-[var(--selection)]" : v.index % 2 === 1 && "bg-[var(--row-alt)]")}
              style={{ top: v.start, height: ROW_H }}
            />
          ))}
          <svg className="absolute inset-0 overflow-visible" width={width} height={p.totalHeight}>
            <defs>
              <marker id="df-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M0,0 L8,4 L0,8 z" fill="var(--link)" />
              </marker>
              <marker id="df-arrow-sel" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M0,0 L8,4 L0,8 z" fill="var(--brand)" />
              </marker>
              <marker id="df-arrow-crit" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M0,0 L8,4 L0,8 z" fill="var(--bar-critical)" />
              </marker>
            </defs>
            {statusDate !== null && <line x1={X(statusDate)} x2={X(statusDate)} y1={0} y2={p.totalHeight} stroke="var(--info)" strokeDasharray="5 3" strokeWidth={1} />}
            {todayMin >= origin && <line x1={X(todayMin)} x2={X(todayMin)} y1={0} y2={p.totalHeight} stroke="var(--today)" strokeWidth={1.5} />}
            {links.map((l) => {
              const sel = depMenu?.id === l.id;
              const color = sel ? "var(--brand)" : l.critical ? "var(--bar-critical)" : "var(--link)";
              return (
                <g key={l.id} className="group/link">
                  <path d={l.d} fill="none" stroke={color} strokeWidth={sel ? 2 : 1} markerEnd={`url(#${sel ? "df-arrow-sel" : l.critical ? "df-arrow-crit" : "df-arrow"})`} className="group-hover/link:[stroke:var(--brand)]" />
                  {!p.linkMode && (
                    <path
                      d={l.d}
                      fill="none"
                      stroke="transparent"
                      strokeWidth={9}
                      data-dep-hit={l.id}
                      className={cn(p.canPlan && "cursor-pointer")}
                      onPointerEnter={(e) =>
                        showTip(
                          e,
                          <div className="space-y-0.5">
                            <div>
                              <span className="text-muted tabular">{l.pred.num}</span> <span className="font-medium">{l.pred.name}</span>
                            </div>
                            <div>
                              → <span className="text-muted tabular">{l.succ.num}</span> <span className="font-medium">{l.succ.name}</span>
                            </div>
                            <div className="text-fg-2">
                              {DEP_TYPES.find((x) => x.v === l.type)?.label ?? l.type}
                              {l.lagMin !== 0 ? ` · décalage ${l.lagMin > 0 ? "+" : "−"}${formatDays(Math.abs(l.lagMin))}` : ""}
                            </div>
                            {p.canPlan && <div className="text-muted text-[11px]">Cliquer pour modifier ou supprimer ce lien</div>}
                          </div>,
                        )
                      }
                      onPointerMove={moveTip}
                      onPointerLeave={hideTip}
                      onClick={(e) => {
                        if (!p.canPlan) return;
                        e.stopPropagation();
                        hideTip();
                        const pt = localPoint(e);
                        setDepMenu({ id: l.id, x: pt.x, y: pt.y });
                      }}
                    />
                  )}
                </g>
              );
            })}
            {p.virtual.map((v) => {
              const t = p.rows[v.index];
              return t ? bar(t, v.start) : null;
            })}
            {dragLine}
            {linkLine}
          </svg>
          {menuDep && depMenu && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setDepMenu(null)} />
              <div
                className="absolute z-40 panel p-3 w-[290px] shadow-[var(--shadow-pop)] text-[12px] space-y-2.5"
                style={{ left: depMenu.x + 8, top: depMenu.y + 8 }}
                onClick={(e) => e.stopPropagation()}
                role="dialog"
                aria-label="Modifier le lien"
              >
                <div className="font-medium leading-snug">
                  {nameOf(menuDep.predecessorId)} <span className="text-muted">→</span> {nameOf(menuDep.successorId)}
                </div>
                <label className="block space-y-1">
                  <span className="text-muted">Type de lien</span>
                  <select className="input h-8 w-full" value={menuDep.type} onChange={(e) => p.onDepUpdate(menuDep.id, { type: e.target.value as DependencyDTO["type"] })}>
                    {DEP_TYPES.map((o) => (
                      <option key={o.v} value={o.v}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="text-muted">Décalage en jours ouvrés (négatif = chevauchement)</span>
                  <input
                    key={`${menuDep.id}-${menuDep.lagMin}`}
                    type="number"
                    step={0.5}
                    className="input h-8 w-full tabular"
                    defaultValue={menuDep.lagMin / 480}
                    onBlur={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v) && Math.round(v * 480) !== menuDep.lagMin) p.onDepUpdate(menuDep.id, { lagMin: Math.round(v * 480) });
                    }}
                    onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                  />
                </label>
                <p className="rounded-md bg-[var(--selection)] px-2 py-1.5 leading-snug">{describeDep(menuDep.type, menuDep.lagMin, nameOf(menuDep.predecessorId), nameOf(menuDep.successorId))}</p>
                <div className="flex justify-between pt-1">
                  <button
                    className="btn-ghost text-[var(--danger)]"
                    onClick={() => {
                      p.onDepDelete(menuDep.id);
                      setDepMenu(null);
                    }}
                  >
                    Supprimer le lien
                  </button>
                  <button className="btn-ghost" onClick={() => setDepMenu(null)}>
                    Fermer
                  </button>
                </div>
              </div>
            </>
          )}
          {drag && drag.kind !== "link" && (
            <div className="absolute z-30 panel px-2 py-1 text-[11px] shadow-[var(--shadow-pop)] pointer-events-none tabular" style={{ left: drag.pointer.x + 12, top: drag.pointer.y + 12 }}>
              {(() => {
                const t = p.rows[rowIndex.get(drag.id) ?? -1];
                if (!t?.start || !t.finish) return null;
                const days = Math.round(drag.dx / px);
                const s = toMin(t.start)! + (drag.kind === "move" ? days * 1440 : 0);
                const f = toMin(t.finish)! + days * 1440;
                return `${formatWall(formatLocal(s), false, p.locale)} → ${formatWall(formatLocal(f), false, p.locale)} (${days >= 0 ? "+" : ""}${days} j)`;
              })()}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
