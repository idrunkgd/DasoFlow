"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { Command } from "cmdk";
import { MessageCircleQuestion, FolderKanban, GitBranch, Kanban, LayoutDashboard, List, Moon, Network, ShoppingCart } from "lucide-react";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useUI } from "@/components/providers";

interface ProjectItem {
  id: string;
  code: string;
  name: string;
}

export function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const router = useRouter();
  const params = useParams<{ id?: string }>();
  const { t, toggleTheme } = useUI();
  const [projects, setProjects] = useState<ProjectItem[]>([]);

  useEffect(() => {
    if (!open) return;
    fetch("/api/projects")
      .then((r) => (r.ok ? r.json() : { projects: [] }))
      .then((d: { projects: ProjectItem[] }) => setProjects(d.projects))
      .catch(() => undefined);
  }, [open]);

  const go = (href: string) => {
    onOpenChange(false);
    router.push(href);
  };
  const item = "flex items-center gap-2 px-2.5 h-8 rounded text-[12.5px] cursor-pointer aria-selected:bg-brand-soft aria-selected:text-brand";

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-black/20 backdrop-blur-[1px] z-50" />
        <Dialog.Content className="fixed left-1/2 top-[18%] -translate-x-1/2 w-[560px] max-w-[92vw] z-50 panel shadow-[var(--shadow-pop)] animate-in overflow-hidden">
          <Dialog.Title className="sr-only">Palette de commandes</Dialog.Title>
          <Command loop>
            <Command.Input placeholder="Rechercher un projet, une vue, une action…" className="w-full h-11 px-4 bg-transparent outline-none border-b border-line text-[14px]" />
            <Command.List className="max-h-[360px] overflow-y-auto p-1.5 scroll-thin">
              <Command.Empty className="px-3 py-6 text-center text-muted">Aucun résultat</Command.Empty>
              {params.id && (
                <Command.Group heading="Projet courant" className="text-[11px] text-muted [&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1.5">
                  {[
                    ["overview", t("view.overview"), LayoutDashboard],
                    ["mindmap", t("view.mindmap"), Network],
                    ["gantt", t("view.gantt"), GitBranch],
                    ["list", t("view.list"), List],
                    ["kanban", t("view.kanban"), Kanban],
                    ["purchases", t("view.purchases"), ShoppingCart],
                    ["points", t("view.points"), MessageCircleQuestion],
                  ].map(([v, label, Icon]) => {
                    const I = Icon as typeof List;
                    return (
                      <Command.Item key={v as string} className={item} onSelect={() => go(`/projects/${params.id}/${v}`)}>
                        <I className="size-4 text-muted" /> {label as string}
                      </Command.Item>
                    );
                  })}
                </Command.Group>
              )}
              <Command.Group heading="Projets" className="text-[11px] text-muted [&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1.5">
                {projects.map((p) => (
                  <Command.Item key={p.id} value={`${p.code} ${p.name}`} className={item} onSelect={() => go(`/projects/${p.id}/gantt`)}>
                    <FolderKanban className="size-4 text-muted" />
                    <span className="font-mono text-[11px] text-muted">{p.code}</span> {p.name}
                  </Command.Item>
                ))}
              </Command.Group>
              <Command.Group heading="Navigation" className="text-[11px] text-muted [&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1.5">
                {(
                  [
                    ["/", "nav.home"],
                    ["/projects", "nav.projects"],
                    ["/portfolio", "nav.portfolio"],
                    ["/my-tasks", "nav.myTasks"],
                    ["/resources", "nav.resources"],
                  ] as const
                ).map(([href, key]) => (
                  <Command.Item key={href} className={item} onSelect={() => go(href)}>
                    {t(key)}
                  </Command.Item>
                ))}
                <Command.Item
                  className={item}
                  onSelect={() => {
                    toggleTheme();
                    onOpenChange(false);
                  }}
                >
                  <Moon className="size-4 text-muted" /> Basculer le thème clair / sombre
                </Command.Item>
              </Command.Group>
            </Command.List>
          </Command>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
