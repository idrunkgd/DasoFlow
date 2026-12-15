"use client";

import {
  AlertTriangle,
  Check,
  CloudOff,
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
  MessageCircleQuestion,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { useUI } from "@/components/providers";
import { useProject } from "@/lib/client/store";
import type { MessageKey } from "@/lib/i18n";
import { cn, formatWall } from "@/lib/utils";
import { ProjectTabs } from "./project-tabs";
import { PurchasePanel } from "./purchase-panel";
import { TaskPanel } from "./task-panel";

const TABS: { seg: string; key: MessageKey; icon: typeof List; expert?: boolean }[] = [
  { seg: "overview", key: "view.overview", icon: LayoutDashboard },
  { seg: "report", key: "view.report", icon: Presentation },
  { seg: "mindmap", key: "view.mindmap", icon: Network },
  { seg: "gantt", key: "view.gantt", icon: GitBranch },
  { seg: "list", key: "view.list", icon: List, expert: true },
  { seg: "kanban", key: "view.kanban", icon: Kanban },
  { seg: "points", key: "view.points", icon: MessageCircleQuestion },
  { seg: "purchases", key: "view.purchases", icon: ShoppingCart },
  // Masqués pour l'instant (pages toujours accessibles par leur adresse) : calendrier et documents.
  // { seg: "calendar", key: "view.calendar", icon: CalendarRange, expert: true },
  { seg: "resources", key: "view.resources", icon: Users, expert: true },
  { seg: "risks", key: "view.risks", icon: ShieldAlert, expert: true },
  // { seg: "documents", key: "view.documents", icon: FileText, expert: true },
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
      <header className={cn("df-proj-head no-print shrink-0", fullscreen && "hidden")} style={{ "--proj": snap?.project.color ?? "var(--brand)" } as React.CSSProperties}>
        <div className="flex items-center gap-3 px-5" style={{ height: "var(--header-h)" }}>
          <div className="min-w-0 flex items-center gap-3">
            <span className="df-proj-badge" aria-hidden>
              {(snap?.project.code || snap?.project.name || "?").replace(/[^A-Za-z0-9]/g, "").slice(0, 2).toUpperCase()}
            </span>
            <div className="min-w-0">
              <h1 className="font-semibold truncate leading-tight" style={{ fontSize: "var(--title-fs)" }}>
                {snap?.project.name ?? "…"}
              </h1>
              <div className="flex items-center gap-2 text-[12.5px] text-muted leading-tight mt-0.5">
                {snap?.project.code && <span className="font-mono">{snap.project.code}</span>}
                {snap?.project.clientName && <span className="truncate">· {snap.project.clientName}</span>}
              </div>
            </div>
          </div>
          <div className="ml-auto flex items-center gap-1 text-muted" style={{ fontSize: "var(--fs-ui)" }}>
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
            <button className="btn-icon" onClick={undo} disabled={!canUndo} title="Annuler (Ctrl+Z)" aria-label="Annuler">
              <Undo2 className="size-[18px]" />
            </button>
            <button className="btn-icon" onClick={redo} disabled={!canRedo} title="Rétablir (Ctrl+Shift+Z)" aria-label="Rétablir">
              <Redo2 className="size-[18px]" />
            </button>
          </div>
        </div>
        <ProjectTabs
          tabs={TABS.filter((tab) => expert || !tab.expert || tab.seg === seg).map((tab) => ({ seg: tab.seg, label: t(tab.key), icon: tab.icon }))}
          active={seg}
          hrefOf={(sg) => `/projects/${projectId}/${sg}`}
        />
      </header>
      <div className="flex-1 min-h-0 relative flex">
        <div className="relative flex-1 min-w-0 min-h-0 flex flex-col">
          {snap ? (
            children
          ) : (
            <div className="flex-1 grid place-items-center text-muted">
              <Loader2 className="size-5 animate-spin" />
            </div>
          )}
          {(seg === "gantt" || seg === "mindmap") && (
            <button
              className={cn("no-print btn-outline absolute right-3 z-20 shadow-sm", seg === "gantt" ? "bottom-12" : "bottom-3")}
              onClick={toggleFullscreen}
              title={fullscreen ? "Quitter le plein écran" : "Plein écran"}
            >
              {fullscreen ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
            </button>
          )}
        </div>
        {snap && <TaskPanel />}
        {snap && <PurchasePanel />}
      </div>
    </div>
  );
}
