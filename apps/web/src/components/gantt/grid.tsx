"use client";

import { ChevronDown, ChevronRight, GripVertical, Plus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useUI } from "@/components/providers";
import type { TaskDTO } from "@/lib/model";
import { cn } from "@/lib/utils";
import type { ColumnCtx, ColumnDef } from "./columns";
import { hideTip, moveTip, showTip } from "./hover-tip";

/** Colonnes dotées d'un champ de filtre dans l'en-tête. */
export const FILTER_COLUMNS: Record<string, string> = { num: "ex. 12, 40-60", name: "Filtrer…" };

/** Hauteur de ligne du Gantt, selon la taille d'affichage (liaison vivante : relue à chaque rendu). */
export let ROW_H = 30;
export function setGanttDensity(size: "standard" | "large") {
  ROW_H = size === "large" ? 34 : 30;
}
export const HEADER_H = 44;
export const GHOST = "__ghost";

export interface ActiveCell {
  row: string;
  col: string;
}

export interface GridProps {
  rows: TaskDTO[];
  virtual: { index: number; start: number }[];
  totalHeight: number;
  columns: (ColumnDef & { width: number })[];
  ctx: ColumnCtx;
  active: ActiveCell | null;
  editing: { cell: ActiveCell; seed: string | null } | null;
  selection: Set<string>;
  collapsed: Set<string>;
  childCount: Map<string, number>;
  canEdit: (col: ColumnDef, t: TaskDTO | null) => boolean;
  onCellClick: (cell: ActiveCell, e: React.MouseEvent) => void;
  onCellDoubleClick: (cell: ActiveCell) => void;
  onCommit: (cell: ActiveCell, value: string, move: "down" | "right" | "left" | "none") => void;
  onCancel: () => void;
  onToggle: (id: string) => void;
  onResizeColumn: (key: string, width: number) => void;
  onReorderColumn: (from: string, to: string) => void;
  onHeaderMenu: (key: string, e: React.MouseEvent) => void;
  scrollRef: React.RefObject<HTMLDivElement | null>;
  onScroll: () => void;
  ghostEnabled: boolean;
  /** Filtres par colonne (saisis dans l'en-tête). */
  filters: Record<string, string>;
  onFilter: (key: string, value: string) => void;
  /** Glisser-déposer des lignes (désactivé si filtre actif ou droits insuffisants). */
  rowDragEnabled: boolean;
  onMoveRows: (draggedId: string, targetId: string, zone: "before" | "after" | "inside") => void;
}

function CellEditor({
  col,
  initial,
  seed,
  ctx,
  onCommit,
  onCancel,
}: {
  col: ColumnDef;
  initial: string;
  seed: string | null;
  ctx: ColumnCtx;
  onCommit: (v: string, move: "down" | "right" | "left" | "none") => void;
  onCancel: () => void;
}) {
  const [v, setV] = useState(seed ?? initial);
  const ref = useRef<HTMLInputElement & HTMLSelectElement>(null);
  const inputRef = ref as unknown as React.RefObject<HTMLInputElement | null>;
  const done = useRef(false);
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.focus();
    if (el.tagName === "INPUT" && el.type === "text") {
      if (seed !== null) el.setSelectionRange(seed.length, seed.length);
      else el.select();
    }
  }, [seed]);
  const finish = (move: "down" | "right" | "left" | "none", value = v) => {
    if (done.current) return;
    done.current = true;
    onCommit(value, move);
  };
  const keys = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === "Enter") {
      e.preventDefault();
      finish("down");
    } else if (e.key === "Tab") {
      e.preventDefault();
      finish(e.shiftKey ? "left" : "right");
    } else if (e.key === "Escape") {
      e.preventDefault();
      done.current = true;
      onCancel();
    }
  };
  const cls = "absolute inset-0 w-full h-full px-1.5 bg-surface outline-none border-2 border-[var(--brand)] text-[length:var(--grid-fs)] z-10";
  if (col.editor === "select") {
    return (
      <select
        ref={ref}
        className={cls}
        value={v}
        onChange={(e) => {
          setV(e.target.value);
          finish("none", e.target.value);
        }}
        onKeyDown={keys}
        onBlur={() => finish("none")}
      >
        {col.options?.(ctx).map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    );
  }
  return (
    <input
      ref={ref}
      type={col.editor === "date" ? "date" : "text"}
      className={cn(cls, col.align === "right" && "text-right")}
      value={v}
      onChange={(e) => setV(e.target.value)}
      onKeyDown={keys}
      onBlur={() => finish("none")}
      aria-label={col.key}
    />
  );
}

export function Grid(p: GridProps) {
  const { t } = useUI();
  const [dragCol, setDragCol] = useState<string | null>(null);
  const dragRow = useRef<string | null>(null);
  const [drop, setDrop] = useState<{ id: string; zone: "before" | "after" | "inside" } | null>(null);
  const zoneOf = (task: TaskDTO, e: React.DragEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    const y = (e.clientY - r.top) / r.height;
    const summary = (p.childCount.get(task.id) ?? 0) > 0;
    if (summary) return y < 0.25 ? "before" : y > 0.75 ? "after" : "inside";
    return y < 0.5 ? "before" : "after";
  };
  const endRowDrag = () => {
    dragRow.current = null;
    setDrop(null);
  };
  const totalWidth = 28 + p.columns.reduce((s, c) => s + c.width, 0);

  const startResize = (key: string, startW: number, e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const x0 = e.clientX;
    const move = (ev: PointerEvent) => p.onResizeColumn(key, Math.max(36, Math.min(800, startW + ev.clientX - x0)));
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const renderRow = (task: TaskDTO | null, index: number, top: number) => {
    const rowId = task?.id ?? GHOST;
    const selected = task && p.selection.has(task.id);
    return (
      <div
        key={rowId}
        role="row"
        aria-rowindex={index + 2}
        aria-selected={!!selected}
        data-row-id={task ? rowId : undefined}
        className={cn(
          "group/row absolute left-0 flex border-b border-line/70",
          selected ? "bg-[var(--selection)]" : index % 2 === 1 && "bg-[var(--row-alt)]",
          task?.isSummary && "font-medium",
          drop?.id === rowId && drop.zone === "inside" && "outline outline-2 -outline-offset-2 outline-[var(--brand)] bg-[var(--selection)]",
        )}
        style={{ top, height: ROW_H, width: totalWidth }}
        onDragOver={
          task
            ? (e) => {
                if (!dragRow.current) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                const zone = zoneOf(task, e);
                setDrop((d) => (d?.id === task.id && d.zone === zone ? d : { id: task.id, zone }));
              }
            : undefined
        }
        onDrop={
          task
            ? (e) => {
                const from = dragRow.current;
                if (!from) return;
                e.preventDefault();
                const zone = zoneOf(task, e);
                endRowDrag();
                if (from !== task.id) p.onMoveRows(from, task.id, zone);
              }
            : undefined
        }
      >
        {drop?.id === rowId && drop.zone !== "inside" && (
          <div className="pointer-events-none absolute left-0 right-0 z-30 h-0.5 bg-[var(--brand)]" style={{ [drop.zone === "before" ? "top" : "bottom"]: -1, marginLeft: 28 + (task ? (task.outlineLevel - 1) * 16 : 0) }}>
            <span className="absolute -left-1 -top-[3px] size-2 rounded-full bg-[var(--brand)]" />
          </div>
        )}
        <div
          className={cn(
            "w-7 shrink-0 border-r border-line/70 grid place-items-center text-[10px] text-muted select-none hover:bg-surface-2",
            task && p.rowDragEnabled ? "cursor-grab active:cursor-grabbing" : "cursor-default",
          )}
          draggable={!!task && p.rowDragEnabled}
          onDragStart={(e) => {
            if (!task) return;
            hideTip();
            dragRow.current = task.id;
            e.dataTransfer.effectAllowed = "move";
            e.dataTransfer.setData("text/plain", task.name);
            const rowEl = e.currentTarget.parentElement;
            if (rowEl) e.dataTransfer.setDragImage(rowEl, 14, ROW_H / 2);
          }}
          onDragEnd={endRowDrag}
          onClick={(e) => task && p.onCellClick({ row: rowId, col: "__row" }, e)}
          title={task ? (p.rowDragEnabled ? "Cliquer pour sélectionner la ligne, glisser pour la déplacer" : "Sélectionner la ligne") : undefined}
          aria-label={task && p.rowDragEnabled ? `Déplacer ${task.name}` : undefined}
        >
          {task ? (
            <>
              {p.rowDragEnabled && <GripVertical className="size-3.5 hidden group-hover/row:block" />}
              {task.critical && p.ctx.expert ? <span className={cn("size-1.5 rounded-full bg-[var(--bar-critical)]", p.rowDragEnabled && "group-hover/row:hidden")} /> : ""}
            </>
          ) : (
            <Plus className="size-3" />
          )}
        </div>
        {p.columns.map((col) => {
          const cell = { row: rowId, col: col.key };
          const isActive = p.active?.row === rowId && p.active.col === col.key;
          const isEditing = p.editing?.cell.row === rowId && p.editing.cell.col === col.key;
          const editable = p.canEdit(col, task);
          return (
            <div
              key={col.key}
              role="gridcell"
              className={cn(
                "relative shrink-0 border-r border-line/60 px-1.5 flex items-center overflow-hidden whitespace-nowrap text-[length:var(--grid-fs)]",
                col.align === "right" && "justify-end",
                col.align === "center" && "justify-center",
                isActive && !isEditing && "outline outline-2 -outline-offset-2 outline-[var(--brand)]",
                !editable && task && col.editor && "text-fg-2",
              )}
              style={{ width: col.width }}
              onClick={(e) => {
                hideTip();
                p.onCellClick(cell, e);
              }}
              onDoubleClick={() => {
                hideTip();
                p.onCellDoubleClick(cell);
              }}
              onPointerEnter={col.tooltip && task ? (e) => !isEditing && showTip(e, col.tooltip!(task, p.ctx)) : undefined}
              onPointerMove={col.tooltip && task ? moveTip : undefined}
              onPointerLeave={col.tooltip && task ? hideTip : undefined}
            >
              {col.key === "name" && task && (
                <span className="shrink-0 flex items-center" style={{ paddingLeft: (task.outlineLevel - 1) * 16 }}>
                  {(p.childCount.get(task.id) ?? 0) > 0 ? (
                    <button
                      className="size-4 grid place-items-center text-muted hover:text-fg"
                      onClick={(e) => {
                        e.stopPropagation();
                        p.onToggle(task.id);
                      }}
                      aria-label={p.collapsed.has(task.id) ? "Déployer" : "Replier"}
                    >
                      {p.collapsed.has(task.id) ? <ChevronRight className="size-3.5" /> : <ChevronDown className="size-3.5" />}
                    </button>
                  ) : (
                    <span className="w-4" />
                  )}
                </span>
              )}
              {task ? (
                <span className="min-w-0 truncate flex-1 flex items-center" style={{ justifyContent: col.align === "right" ? "flex-end" : col.align === "center" ? "center" : undefined }}>
                  {col.render(task, p.ctx)}
                </span>
              ) : (
                col.key === "name" && <span className="text-muted pl-4 italic">{p.ghostEnabled ? "Saisir une nouvelle tâche…" : ""}</span>
              )}
              {isEditing && (
                <CellEditor
                  col={col}
                  initial={task ? (col.value?.(task, p.ctx) ?? "") : ""}
                  seed={p.editing!.seed}
                  ctx={p.ctx}
                  onCommit={(v, move) => p.onCommit(cell, v, move)}
                  onCancel={p.onCancel}
                />
              )}
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div
      ref={p.scrollRef}
      onScroll={p.onScroll}
      onDragOver={(e) => {
        if (!dragRow.current) return;
        const el = p.scrollRef.current;
        if (!el) return;
        const r = el.getBoundingClientRect();
        if (e.clientY < r.top + HEADER_H + 24) el.scrollTop -= 12;
        else if (e.clientY > r.bottom - 24) el.scrollTop += 12;
      }}
      onDragLeave={(e) => {
        if (dragRow.current && !e.currentTarget.contains(e.relatedTarget as Node | null)) setDrop(null);
      }}
      className="h-full overflow-auto scroll-thin [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="grid" aria-label="Tableau des tâches">
      <div style={{ width: totalWidth }}>
        <div className="sticky top-0 z-20 flex bg-surface border-b border-line" style={{ height: HEADER_H }} role="row">
          <div className="w-7 shrink-0 border-r border-line" />
          {p.columns.map((col) => {
            const filterable = col.key in FILTER_COLUMNS;
            const drag = {
              draggable: true,
              onDragStart: (e: React.DragEvent) => {
                setDragCol(col.key);
                e.dataTransfer.effectAllowed = "move";
              },
            };
            return (
            <div
              key={col.key}
              role="columnheader"
              {...(filterable ? {} : drag)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => {
                if (dragCol && dragCol !== col.key) p.onReorderColumn(dragCol, col.key);
                setDragCol(null);
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                p.onHeaderMenu(col.key, e);
              }}
              className={cn(
                "relative shrink-0 border-r border-line px-1.5 flex text-[11px] font-semibold text-muted select-none",
                filterable ? "flex-col justify-end gap-0.5 pb-1" : "items-end pb-1.5 cursor-grab",
                !filterable && col.align === "right" && "justify-end",
                dragCol === col.key && "opacity-50",
              )}
              style={{ width: col.width }}
              title={filterable ? undefined : `${t(col.label)} — glisser pour réordonner, clic droit pour masquer`}
            >
              <span {...(filterable ? drag : {})} className={cn("truncate", filterable && "cursor-grab", filterable && col.align === "right" && "text-right")} title={filterable ? `${t(col.label)} — glisser pour réordonner, clic droit pour masquer` : undefined}>
                {t(col.label)}
              </span>
              {filterable && (
                <span className="relative block">
                  <input
                    className={cn(
                      "w-full h-[18px] rounded border border-line bg-surface px-1 text-[11px] font-normal text-fg outline-none focus:border-[var(--brand)] placeholder:text-muted/70",
                      p.filters[col.key] && "border-[var(--brand)] bg-[var(--selection)] pr-4",
                      col.align === "right" && "text-right",
                    )}
                    value={p.filters[col.key] ?? ""}
                    placeholder={FILTER_COLUMNS[col.key]}
                    aria-label={`Filtrer la colonne ${t(col.label)}`}
                    onChange={(e) => p.onFilter(col.key, e.target.value)}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === "Escape") p.onFilter(col.key, "");
                    }}
                    onClick={(e) => e.stopPropagation()}
                  />
                  {p.filters[col.key] && (
                    <button className="absolute right-0.5 top-1/2 -translate-y-1/2 text-muted hover:text-fg" onClick={() => p.onFilter(col.key, "")} aria-label={`Effacer le filtre ${t(col.label)}`}>
                      <X className="size-3" />
                    </button>
                  )}
                </span>
              )}
              <span className="absolute right-0 top-0 h-full w-1.5 cursor-col-resize hover:bg-[var(--brand)]/40" onPointerDown={(e) => startResize(col.key, col.width, e)} />
            </div>
            );
          })}
        </div>
        <div className="relative" style={{ height: p.totalHeight }}>
          {p.virtual.map((v) => renderRow(v.index < p.rows.length ? p.rows[v.index]! : null, v.index, v.start))}
        </div>
      </div>
    </div>
  );
}
