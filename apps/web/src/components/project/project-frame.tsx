"use client";

import {
  AlertTriangle,
  CalendarRange,
  Check,
  CloudOff,
  FileText,
  GitBranch,
  Kanban,
  LayoutDashboard,
  List,
  Loader2,
  Maximize2,
  Minimize2,
  Network,
  Presentation,
  Redo2,
  Settings,
  ShieldAlert,
  ShoppingCart,
  Undo2,
  Users,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { useUI } from "@/components/providers";
import { useProject } from "@/lib/client/store";
import type { MessageKey } from "@/lib/i18n";
import { cn, formatWall } from "@/lib/utils";
import { PurchasePanel } from "./purchase-panel";
import { TaskPanel } from "./task-panel";

const TABS: { seg: string; key: MessageKey; icon: typeof List; expert?: boolean }[] = [
  { seg: "overview", key: "view.overview", icon: LayoutDashboard },
  { seg: "report", key: "view.report", icon: Presentation },
  { seg: "mindmap", key: "view.mindmap", icon: Network },
  { seg: "gantt", key: "view.gantt", icon: GitBranch },
  { seg: "list", key: "view.list", icon: List, expert: true },
  { seg: "kanban", key: "view.kanban", icon: Kanban },
  { seg: "purchases", key: "view.purchases", icon: ShoppingCart },
  { seg: "calendar", key: "view.calendar", icon: CalendarRange, expert: true },
  { seg: "resources", key: "view.resources", icon: Users, expert: true },
  { seg: "risks", key: "view.risks", icon: ShieldAlert, expert: true },
  { seg: "documents", key: "view.documents", icon: FileText, expert: true },
  { seg: "settings", key: "view.settings", icon: Settings },
];

function isTyping(e: KeyboardEvent) {
  const el = e.target as HTMLElement | null;
  return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);
}

export function ProjectFrame({ projectId, children }: { projectId: string; children: React.ReactNode }) {
  const pathname = usePathname();
  const { t, locale, expert } = useUI();
  const load = useProject((s) => s.load);
  const snap = useProject((s) => s.snap);
  const loadError = useProject((s) => s.loadError);
  const status = useProject((s) => s.status);
  const pending = useProject((s) => s.pending.length);
  const canUndo = useProject((s) => s.undoStack.length > 0);
  const canRedo = useProject((s) => s.redoStack.length > 0);
  const undo = useProject((s) => s.undo);
  const redo = useProject((s) => s.redo);
  const role = useProject((s) => s.role);
  const [fullscreen, setFullscreen] = useState(false);

  useEffect(() => {
    void load(projectId);
  }, [projectId, load]);

  // Lien direct vers une tâche (notifications, « Mes tâches ») : ?task=<id> ouvre sa fiche et la sélectionne.
  const openTaskFromUrl = useProject((s) => s.openTask);
  const selectFromUrl = useProject((s) => s.select);
  useEffect(() => {
    if (!snap || snap.project.id !== projectId) return;
    const url = new URL(window.location.href);
    const id = url.searchParams.get("task");
    if (!id) return;
    if (snap.tasks.some((x) => x.id === id)) {
      selectFromUrl([id], id);
      openTaskFromUrl(id);
    }
    url.searchParams.delete("task");
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
  }, [snap, projectId, openTaskFromUrl, selectFromUrl]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isTyping(e)) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (mod && e.key.toLowerCase() === "y") {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, redo]);

  useEffect(() => {
    const sb = document.getElementById("df-sidebar");
    if (sb) sb.dataset.fs = String(fullscreen);
    const onFs = () => {
      if (!document.fullscreenElement) setFullscreen(false);
    };
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, [fullscreen]);

  const toggleFullscreen = async () => {
    if (!fullscreen) {
      setFullscreen(true);
      await document.documentElement.requestFullscreen?.().catch(() => undefined);
    } else {
      setFullscreen(false);
      if (document.fullscreenElement) await document.exitFullscreen().catch(() => undefined);
    }
  };

  if (loadError) {
    return (
      <div className="flex-1 grid place-items-center text-muted">
        <div className="text-center">
          <AlertTriangle className="size-6 mx-auto mb-2 text-warning" />
          <p>{loadError}</p>
          <Link href="/projects" className="btn-outline mt-3">
            Retour aux projets
          </Link>
        </div>
      </div>
    );
  }

  const seg = pathname.split("/")[3] ?? "overview";
  const conflicts = snap?.scheduleConflicts.length ?? 0;

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <header className={cn("no-print shrink-0 border-b border-line bg-surface", fullscreen && "hidden")}>
        <div className="h-11 flex items-center gap-3 px-4">
          <div className="min-w-0 flex items-center gap-2">
            <span className="size-2.5 rounded-sm shrink-0" style={{ background: snap?.project.color ?? "var(--brand)" }} />
            <span className="font-mono text-[11px] text-muted">{snap?.project.code}</span>
            <h1 className="font-semibold truncate text-[14px]">{snap?.project.name ?? "…"}</h1>
            {snap?.project.clientName && <span className="text-muted truncate hidden md:inline">· {snap.project.clientName}</span>}
          </div>
          <div className="ml-auto flex items-center gap-1 text-[11.5px] text-muted">
            {snap?.projectFinish && (
              <span className="hidden lg:inline mr-2">
                Fin prévue <b className="text-fg tabular">{formatWall(snap.projectFinish, false, locale)}</b>
              </span>
            )}
            {conflicts > 0 && expert && (
              <span className="chip bg-warning/10 text-warning mr-1" title={snap!.scheduleConflicts.map((c) => c.message).join("\n")}>
                <AlertTriangle className="size-3" /> {conflicts}
              </span>
            )}
            <span className="flex items-center gap-1 mr-2 min-w-[92px] justify-end" aria-live="polite">
              {status === "offline" ? (
                <>
                  <CloudOff className="size-3.5 text-warning" /> {t("common.offline")}
                </>
              ) : status === "saving" || pending > 0 ? (
                <>
                  <Loader2 className="size-3.5 animate-spin" /> {t("common.saving")}
                </>
              ) : (
                <>
                  <Check className="size-3.5 text-success" /> {t("common.saved")}
                </>
              )}
            </span>
            {role && expert && <span className="chip bg-surface-2 text-fg-2 mr-1">{role}</span>}
            <button className="btn-icon" onClick={undo} disabled={!canUndo} title="Annuler (Ctrl+Z)">
              <Undo2 className="size-4" />
            </button>
            <button className="btn-icon" onClick={redo} disabled={!canRedo} title="Rétablir (Ctrl+Shift+Z)">
              <Redo2 className="size-4" />
            </button>
          </div>
        </div>
        <nav className="flex items-center gap-0.5 px-2 -mb-px overflow-x-auto scroll-thin">
          {TABS.filter((tab) => expert || !tab.expert || tab.seg === seg).map((tab) => (
            <Link
              key={tab.seg}
              href={`/projects/${projectId}/${tab.seg}`}
              className={cn(
                "flex items-center gap-1.5 h-8 px-2.5 border-b-2 text-[12.5px] font-medium whitespace-nowrap transition-colors",
                seg === tab.seg ? "border-brand text-fg" : "border-transparent text-muted hover:text-fg",
              )}
            >
              <tab.icon className="size-3.5" strokeWidth={1.75} />
              {t(tab.key)}
            </Link>
          ))}
        </nav>
      </header>
      <div className="flex-1 min-h-0 relative flex">
        <div className="flex-1 min-w-0 min-h-0 flex flex-col">
          {snap ? (
            children
          ) : (
            <div className="flex-1 grid place-items-center text-muted">
              <Loader2 className="size-5 animate-spin" />
            </div>
          )}
        </div>
        {snap && <TaskPanel />}
        {snap && <PurchasePanel />}
        {(seg === "gantt" || seg === "mindmap") && (
          <button
            className="no-print btn-outline absolute right-3 bottom-3 z-20 shadow-sm"
            onClick={toggleFullscreen}
            title={fullscreen ? "Quitter le plein écran" : "Plein écran"}
          >
            {fullscreen ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
          </button>
        )}
      </div>
    </div>
  );
}
