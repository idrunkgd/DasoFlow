"use client";

import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";

/**
 * Info-bulle rapide du Gantt (barres, colonnes de liens).
 * État global hors React : afficher / déplacer l'info-bulle ne redessine pas le tableau ni la frise.
 */
type Tip = { x: number; y: number; content: ReactNode } | null;

let state: Tip = null;
let pending: { x: number; y: number; content: ReactNode } | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

const DELAY = 120;

export function showTip(e: { clientX: number; clientY: number }, content: ReactNode) {
  if (content === null || content === undefined || content === false) return hideTip();
  pending = { x: e.clientX, y: e.clientY, content };
  if (state) {
    state = pending;
    emit();
    return;
  }
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    if (!pending) return;
    state = pending;
    emit();
  }, DELAY);
}

export function moveTip(e: { clientX: number; clientY: number }) {
  if (pending) pending = { ...pending, x: e.clientX, y: e.clientY };
  if (!state) return;
  state = { ...state, x: e.clientX, y: e.clientY };
  emit();
}

export function hideTip() {
  pending = null;
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  if (!state) return;
  state = null;
  emit();
}

/** Couche d'affichage : à monter une seule fois (dans la vue Gantt). */
export function HoverTipLayer() {
  const tip = useSyncExternalStore(subscribe, () => state, () => null);
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
    const off = () => hideTip();
    window.addEventListener("scroll", off, true);
    window.addEventListener("blur", off);
    return () => {
      window.removeEventListener("scroll", off, true);
      window.removeEventListener("blur", off);
      hideTip();
    };
  }, []);
  if (!mounted || !tip) return null;
  const W = 440;
  const left = Math.max(8, Math.min(tip.x + 14, window.innerWidth - W - 8));
  const below = tip.y + 18 < window.innerHeight - 160;
  return createPortal(
    <div
      role="tooltip"
      data-gantt-tip
      className="fixed z-[200] pointer-events-none rounded-md border border-line bg-surface shadow-lg px-2.5 py-1.5 text-[12px] leading-snug text-fg"
      style={{ left, top: below ? tip.y + 18 : tip.y - 12, maxWidth: W, transform: below ? undefined : "translateY(-100%)" }}
    >
      {tip.content}
    </div>,
    document.body,
  );
}
