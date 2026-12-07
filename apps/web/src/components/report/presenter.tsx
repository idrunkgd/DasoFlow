"use client";

import { ChevronLeft, ChevronRight, Expand, Grid2X2, Loader2, Shrink } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useProject } from "@/lib/client/store";
import { buildReport, type ReportOptions } from "@/lib/report";
import { cn } from "@/lib/utils";
import { loadReportOptions, reportStorageKey, useReportExtras } from "./report-data";
import { SlideView } from "./slide-view";
import { buildSlides, SLIDE_H, SLIDE_W } from "./slides";

/**
 * Présentation web des slides de statut (nouvel onglet du navigateur) : une slide à la fois,
 * mise à l'échelle de la fenêtre, navigation au clavier, plein écran, vue d'ensemble.
 * Les données sont celles du projet en temps réel ; les réglages suivent l'onglet Rapport.
 */
export function Presenter({ projectId, date }: { projectId: string; date?: string }) {
  const load = useProject((s) => s.load);
  const snap = useProject((s) => s.snap);
  const loadError = useProject((s) => s.loadError);
  const [opts, setOpts] = useState<ReportOptions | null>(null);
  const { baseline, risks } = useReportExtras(projectId);
  const [index, setIndex] = useState(0);
  const [overview, setOverview] = useState(false);
  const [fs, setFs] = useState(false);
  const [vp, setVp] = useState({ w: 1280, h: 720 });
  const [idle, setIdle] = useState(false);

  useEffect(() => {
    void load(projectId);
  }, [projectId, load]);

  // Réglages partagés avec l'onglet Rapport : mis à jour en direct quand on les modifie là-bas.
  useEffect(() => {
    setOpts(loadReportOptions(projectId, date));
    const onStorage = (e: StorageEvent) => e.key === reportStorageKey(projectId) && setOpts(loadReportOptions(projectId, date));
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [projectId, date]);

  useEffect(() => {
    const on = () => setVp({ w: window.innerWidth, h: window.innerHeight });
    on();
    window.addEventListener("resize", on);
    const onFs = () => setFs(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onFs);
    return () => {
      window.removeEventListener("resize", on);
      document.removeEventListener("fullscreenchange", onFs);
    };
  }, []);

  const slides = useMemo(() => (snap && opts ? buildSlides(buildReport(snap, opts, { baseline, risks }), opts) : []), [snap, opts, baseline, risks]);
  const count = slides.length;
  useEffect(() => {
    if (count && index > count - 1) setIndex(count - 1);
  }, [count, index]);
  useEffect(() => {
    if (snap) document.title = `${snap.project.name} — Rapport de statut`;
  }, [snap]);

  // Slide visible dans l'URL (#3) : un rechargement garde la position.
  useEffect(() => {
    const n = Number(window.location.hash.slice(1));
    if (n > 0) setIndex(n - 1);
  }, []);
  useEffect(() => {
    if (count) history.replaceState(null, "", `#${index + 1}`);
  }, [index, count]);

  const go = useCallback((d: number) => setIndex((i) => Math.max(0, Math.min(count - 1, i + d))), [count]);
  const toggleFs = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else void document.documentElement.requestFullscreen?.().catch(() => undefined);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      switch (e.key) {
        case "ArrowRight":
        case "ArrowDown":
        case "PageDown":
        case " ":
        case "Enter":
          e.preventDefault();
          if (overview) setOverview(false);
          else go(1);
          break;
        case "ArrowLeft":
        case "ArrowUp":
        case "PageUp":
        case "Backspace":
          e.preventDefault();
          go(-1);
          break;
        case "Home":
          setIndex(0);
          break;
        case "End":
          setIndex(count - 1);
          break;
        case "f":
        case "F":
          toggleFs();
          break;
        case "g":
        case "G":
        case "o":
        case "O":
          setOverview((v) => !v);
          break;
        case "Escape":
          if (overview) setOverview(false);
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, count, overview, toggleFs]);

  // Les commandes s'effacent après 2,5 s sans mouvement de souris.
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const wake = () => {
      setIdle(false);
      clearTimeout(t);
      t = setTimeout(() => setIdle(true), 2500);
    };
    wake();
    window.addEventListener("mousemove", wake);
    return () => {
      clearTimeout(t);
      window.removeEventListener("mousemove", wake);
    };
  }, []);

  if (loadError) return <div className="h-screen grid place-items-center bg-[#14141f] text-white/80">{loadError}</div>;
  if (!snap || !opts)
    return (
      <div className="h-screen grid place-items-center bg-[#14141f] text-white/70">
        <Loader2 className="size-6 animate-spin" />
      </div>
    );
  if (!count) return <div className="h-screen grid place-items-center bg-[#14141f] text-white/80">Aucune section cochée dans l'onglet Rapport.</div>;

  const scale = Math.min(vp.w / SLIDE_W, vp.h / SLIDE_H);
  const cur = slides[Math.min(index, count - 1)]!;

  if (overview) {
    const cols = vp.w > 1400 ? 4 : vp.w > 900 ? 3 : 2;
    const tw = (Math.min(vp.w, 1800) - 48 - (cols - 1) * 16) / cols;
    const ts = tw / SLIDE_W;
    return (
      <div className="min-h-screen bg-[#14141f] p-6" role="list" aria-label="Vue d'ensemble des slides">
        <div className="mx-auto grid gap-4" style={{ gridTemplateColumns: `repeat(${cols}, ${tw}px)`, width: "fit-content" }}>
          {slides.map((s, i) => (
            <button
              key={s.key}
              role="listitem"
              className={cn("text-left rounded-md overflow-hidden ring-2 ring-transparent hover:ring-white/40", i === index && "ring-[var(--brand)]")}
              onClick={() => {
                setIndex(i);
                setOverview(false);
              }}
            >
              <div style={{ width: tw, height: SLIDE_H * ts }} className="bg-white overflow-hidden">
                <div style={{ transform: `scale(${ts})`, transformOrigin: "0 0", width: SLIDE_W, height: SLIDE_H }}>
                  <SlideView slide={s} />
                </div>
              </div>
              <div className="px-1 py-1 text-[12px] text-white/70 tabular">
                {i + 1} · {s.title}
              </div>
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className={cn("h-screen w-screen overflow-hidden bg-[#14141f] relative select-none", idle && "cursor-none")} aria-label="Présentation du rapport de statut">
      <div
        className="absolute"
        style={{ width: SLIDE_W * scale, height: SLIDE_H * scale, left: (vp.w - SLIDE_W * scale) / 2, top: (vp.h - SLIDE_H * scale) / 2 }}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          go(e.clientX - r.left < r.width / 3 ? -1 : 1);
        }}
      >
        <div style={{ transform: `scale(${scale})`, transformOrigin: "0 0", width: SLIDE_W, height: SLIDE_H }}>
          <SlideView slide={cur} />
        </div>
      </div>
      <div
        className={cn(
          "absolute bottom-4 left-1/2 -translate-x-1/2 flex items-center gap-1 rounded-full bg-black/70 text-white px-2 py-1 text-[12.5px] transition-opacity",
          idle ? "opacity-0" : "opacity-100",
        )}
      >
        <button className="size-8 grid place-items-center rounded-full hover:bg-white/15 disabled:opacity-30" onClick={() => go(-1)} disabled={index === 0} aria-label="Slide précédente">
          <ChevronLeft className="size-4" />
        </button>
        <span className="px-2 tabular" aria-live="polite" data-testid="slide-counter">
          {index + 1} / {count}
        </span>
        <button className="size-8 grid place-items-center rounded-full hover:bg-white/15 disabled:opacity-30" onClick={() => go(1)} disabled={index >= count - 1} aria-label="Slide suivante">
          <ChevronRight className="size-4" />
        </button>
        <span className="w-px h-5 bg-white/20 mx-1" />
        <button className="size-8 grid place-items-center rounded-full hover:bg-white/15" onClick={() => setOverview(true)} aria-label="Vue d'ensemble (G)" title="Vue d'ensemble (G)">
          <Grid2X2 className="size-4" />
        </button>
        <button className="size-8 grid place-items-center rounded-full hover:bg-white/15" onClick={toggleFs} aria-label={fs ? "Quitter le plein écran (F)" : "Plein écran (F)"} title={fs ? "Quitter le plein écran (F)" : "Plein écran (F)"}>
          {fs ? <Shrink className="size-4" /> : <Expand className="size-4" />}
        </button>
      </div>
    </div>
  );
}
