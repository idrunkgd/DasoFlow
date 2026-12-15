"use client";

import { parseLocal } from "@dasoflow/engine";
import { useEffect, useMemo, useRef, useState } from "react";
import type { TaskDTO } from "@/lib/model";
import { buildTicks, levelForPx } from "./scale";

/** Raccourcis de zoom : nombre de jours affichés dans la largeur visible. */
export const ZOOM_SPANS = [
  { label: "2 sem.", days: 14, title: "2 semaines" },
  { label: "1 mois", days: 30.5, title: "1 mois" },
  { label: "4 mois", days: 122, title: "4 mois" },
  { label: "1 an", days: 365, title: "1 an" },
];

interface Props {
  scrollRef: React.RefObject<HTMLDivElement | null>;
  fromDay: number;
  toDay: number;
  px: number;
  tasks: TaskDTO[];
  locale: "fr" | "en";
  /** Affiche `days` jours à partir de `startDay` (zoom + défilement). */
  onView: (startDay: number, days: number) => void;
  onVisibleDays?: (days: number) => void;
}

/**
 * Vue d'ensemble du projet sous le Gantt, avec une fenêtre glissante :
 * glisser la fenêtre pour se déplacer, tirer ses bords pour zoomer, cliquer ailleurs pour s'y rendre.
 */
export function GanttNavigator({ scrollRef, fromDay, toDay, px, tasks, locale, onView, onVisibleDays }: Props) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(0);
  const [view, setView] = useState({ start: fromDay, days: 30 });

  // Largeur de la vue d'ensemble
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  // Fenêtre visible du Gantt (défilement, redimensionnement, zoom)
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let raf = 0;
    const read = () => {
      raf = 0;
      const days = el.clientWidth / px;
      setView({ start: fromDay + el.scrollLeft / px, days });
      onVisibleDays?.(days);
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(read);
    };
    schedule();
    el.addEventListener("scroll", schedule, { passive: true });
    const ro = new ResizeObserver(schedule);
    ro.observe(el);
    return () => {
      el.removeEventListener("scroll", schedule);
      ro.disconnect();
      if (raf) cancelAnimationFrame(raf);
    };
  }, [scrollRef, px, fromDay, onVisibleDays]);

  const span = Math.max(1, toDay - fromDay);
  const s = W / span; // px de la vue d'ensemble par jour
  const ticks = useMemo(() => (W ? buildTicks(levelForPx(s), fromDay, toDay, locale, s) : { top: [], bottom: [] }), [W, s, fromDay, toDay, locale]);
  const bars = useMemo(
    () =>
      tasks
        .filter((t) => t.outlineLevel === 1 && t.start && t.finish)
        .map((t, i) => ({ id: t.id, a: parseLocal(t.start!) / 1440, b: parseLocal(t.finish!) / 1440, lane: i % 4, ms: t.isMilestone })),
    [tasks],
  );
  const today = Date.now() / 86_400_000;

  const winLeft = (view.start - fromDay) * s;
  const winW = Math.max(6, view.days * s);

  // ---- Interactions -----------------------------------------------------------------
  const drag = useRef<{ mode: "move" | "left" | "right"; x0: number; start0: number; days0: number } | null>(null);
  const raf = useRef(0);
  const pending = useRef<(() => void) | null>(null);
  const run = (f: () => void) => {
    pending.current = f;
    if (!raf.current)
      raf.current = requestAnimationFrame(() => {
        raf.current = 0;
        pending.current?.();
        pending.current = null;
      });
  };
  const scrollTo = (startDay: number) => {
    const el = scrollRef.current;
    if (el) el.scrollLeft = Math.max(0, (startDay - fromDay) * px);
  };
  const dayAt = (clientX: number) => {
    const r = boxRef.current!.getBoundingClientRect();
    return fromDay + (clientX - r.left) / s;
  };

  const onPointerDown = (e: React.PointerEvent, mode: "move" | "left" | "right" | "bg") => {
    if (e.button !== 0 || !s) return;
    e.preventDefault();
    e.stopPropagation();
    let start0 = view.start;
    if (mode === "bg") {
      // Cliquer hors de la fenêtre : s'y centrer, puis on peut continuer à glisser.
      start0 = dayAt(e.clientX) - view.days / 2;
      scrollTo(start0);
    }
    drag.current = { mode: mode === "bg" ? "move" : mode, x0: e.clientX, start0, days0: view.days };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dd = (e.clientX - d.x0) / s;
    if (d.mode === "move") run(() => scrollTo(d.start0 + dd));
    else if (d.mode === "left") {
      const end = d.start0 + d.days0;
      const days = Math.max(3, d.days0 - dd);
      run(() => onView(end - days, days));
    } else {
      const days = Math.max(3, d.days0 + dd);
      run(() => onView(d.start0, days));
    }
  };
  const onPointerUp = () => {
    drag.current = null;
  };

  const labelDate = (day: number) =>
    new Date(day * 86_400_000).toLocaleDateString(locale === "fr" ? "fr-BE" : "en-GB", { day: "2-digit", month: "short", year: "2-digit", timeZone: "UTC" });

  return (
    <div
      ref={boxRef}
      className="relative h-full overflow-hidden select-none cursor-pointer bg-surface-2/40"
      onPointerDown={(e) => onPointerDown(e, "bg")}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      role="slider"
      aria-label="Vue d'ensemble du planning : glisser la fenêtre pour se déplacer, tirer ses bords pour zoomer"
      aria-valuemin={fromDay}
      aria-valuemax={toDay}
      aria-valuenow={Math.round(view.start)}
      aria-valuetext={`${labelDate(view.start)} → ${labelDate(view.start + view.days)}`}
      data-gantt-navigator
    >
      {ticks.bottom.map((t) => (
        <div key={`b${t.x}`} className="absolute top-0 bottom-0 border-l border-line/60" style={{ left: t.x }} />
      ))}
      {ticks.top.map((t) => (
        <div key={`t${t.x}`} className="absolute top-0 border-l border-line pl-1 text-[9.5px] leading-[12px] text-muted whitespace-nowrap overflow-hidden" style={{ left: t.x, width: t.w }}>
          {t.label}
        </div>
      ))}
      {bars.map((b) =>
        b.ms ? (
          <div key={b.id} className="absolute size-[5px] rotate-45 bg-fg-2/70" style={{ left: (b.a - fromDay) * s - 2.5, top: 14 + b.lane * 4 }} />
        ) : (
          <div key={b.id} className="absolute h-[3px] rounded-full bg-[var(--bar)] opacity-70" style={{ left: (b.a - fromDay) * s, width: Math.max(2, (b.b - b.a) * s), top: 14 + b.lane * 4 }} />
        ),
      )}
      {today > fromDay && today < toDay && <div className="absolute top-0 bottom-0 w-px bg-[var(--today,#ef4444)]" style={{ left: (today - fromDay) * s }} />}
      {/* Fenêtre glissante */}
      <div
        className="absolute top-0.5 bottom-0.5 rounded-[3px] border-2 border-[var(--brand)] bg-[var(--brand)]/10 cursor-grab active:cursor-grabbing"
        style={{ left: winLeft, width: winW }}
        onPointerDown={(e) => onPointerDown(e, "move")}
        title={`${labelDate(view.start)} → ${labelDate(view.start + view.days)} — glisser pour se déplacer, tirer les bords pour zoomer`}
        data-nav-window
      >
        <div className="absolute -left-1.5 top-0 bottom-0 w-3 cursor-ew-resize" onPointerDown={(e) => onPointerDown(e, "left")} data-nav-edge="left" />
        <div className="absolute -right-1.5 top-0 bottom-0 w-3 cursor-ew-resize" onPointerDown={(e) => onPointerDown(e, "right")} data-nav-edge="right" />
      </div>
    </div>
  );
}
