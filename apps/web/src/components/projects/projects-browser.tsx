"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { AlertTriangle, Archive, CalendarDays, FolderPlus, ImagePlus, LayoutGrid, Layers, List, Search, Star, Trash2, Zap } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useUI } from "@/components/providers";
import type { ProjectListItem } from "@/server/queries";
import { cn, formatWall } from "@/lib/utils";

export const STATUS_LABEL: Record<string, string> = { DRAFT: "Brouillon", ACTIVE: "Actif", ON_HOLD: "En pause", COMPLETED: "Terminé", CANCELLED: "Annulé" };

export function ProgressBar({ value, className }: { value: number; className?: string }) {
  return (
    <div className={cn("h-1.5 rounded-full bg-surface-3 overflow-hidden", className)}>
      <div className="h-full bg-brand rounded-full" style={{ width: `${Math.min(100, Math.max(0, value))}%` }} />
    </div>
  );
}

export function ProjectsBrowser({ initial, canCreate }: { initial: ProjectListItem[]; canCreate: boolean }) {
  const { locale } = useUI();
  const router = useRouter();
  const [projects, setProjects] = useState(initial);
  const [q, setQ] = useState("");
  const [group, setGroup] = useState(false);
  const [archived, setArchived] = useState(false);
  const [onlyFav, setOnlyFav] = useState(false);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<"cards" | "list">("cards");
  useEffect(() => {
    try {
      const v = localStorage.getItem("df_projects_view");
      if (v === "list" || v === "cards") setView(v);
    } catch {}
  }, []);
  const pickView = (v: "cards" | "list") => {
    setView(v);
    try {
      localStorage.setItem("df_projects_view", v);
    } catch {}
  };
  const setCover = (id: string, coverVersion: number | null) => setProjects((ps) => ps.map((p) => (p.id === id ? { ...p, coverVersion } : p)));

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return projects
      .filter((p) => (archived ? p.archived : !p.archived))
      .filter((p) => !onlyFav || p.favorite)
      .filter((p) => !s || `${p.code} ${p.name} ${p.clientName ?? ""} ${p.managerName ?? ""}`.toLowerCase().includes(s))
      .sort((a, b) => Number(b.favorite) - Number(a.favorite) || a.code.localeCompare(b.code));
  }, [projects, q, archived, onlyFav]);

  const groups = useMemo(() => {
    if (!group) return [["", shown]] as [string, ProjectListItem[]][];
    const m = new Map<string, ProjectListItem[]>();
    for (const p of shown) {
      const k = p.clientName ?? "Sans client";
      m.set(k, [...(m.get(k) ?? []), p]);
    }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [shown, group]);

  const toggleFav = async (id: string) => {
    const r = await fetch(`/api/projects/${id}/favorite`, { method: "POST" });
    if (r.ok) {
      const { favorite } = (await r.json()) as { favorite: boolean };
      setProjects((ps) => ps.map((p) => (p.id === id ? { ...p, favorite } : p)));
    }
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <header className="h-11 shrink-0 border-b border-line bg-surface flex items-center gap-2 px-4">
        <h1 className="font-semibold text-[14px]">Projets</h1>
        <span className="text-muted text-[12px]">{shown.length}</span>
        <div className="relative ml-4">
          <Search className="size-3.5 absolute left-2 top-1/2 -translate-y-1/2 text-muted" />
          <input className="input h-7 w-[260px] pl-7" placeholder="Code, nom, client, chef de projet…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <button className="btn-ghost" data-active={group} onClick={() => setGroup((g) => !g)}>
          <Layers className={cn("size-3.5", group && "text-brand")} /> Par client
        </button>
        <button className="btn-ghost" onClick={() => setOnlyFav((f) => !f)}>
          <Star className={cn("size-3.5", onlyFav && "text-warning fill-warning")} /> Favoris
        </button>
        <button className="btn-ghost" onClick={() => setArchived((a) => !a)}>
          <Archive className={cn("size-3.5", archived && "text-brand")} /> {archived ? "Archivés" : "Archives"}
        </button>
        <div className="flex items-center rounded-[var(--radius)] border border-line p-0.5 gap-0.5 ml-auto" role="group" aria-label="Affichage">
          <button className={cn("btn h-6 px-2 text-[11.5px]", view === "cards" ? "bg-brand-soft text-brand" : "text-fg-2 hover:bg-surface-2")} aria-pressed={view === "cards"} onClick={() => pickView("cards")} title="Cartes">
            <LayoutGrid className="size-3.5" /> Cartes
          </button>
          <button className={cn("btn h-6 px-2 text-[11.5px]", view === "list" ? "bg-brand-soft text-brand" : "text-fg-2 hover:bg-surface-2")} aria-pressed={view === "list"} onClick={() => pickView("list")} title="Liste">
            <List className="size-3.5" /> Liste
          </button>
        </div>
        {canCreate && (
          <button className="btn-primary" onClick={() => setOpen(true)}>
            <FolderPlus className="size-3.5" /> Nouveau projet
          </button>
        )}
      </header>
      {view === "cards" ? (
        <div className="flex-1 overflow-auto scroll-thin p-5 bg-surface-2/40">
          {groups.map(([g, list]) => (
            <section key={g || "all"} className="mb-6 last:mb-0">
              {g && (
                <h2 className="font-semibold text-[13px] mb-3">
                  {g} <span className="text-muted font-normal">· {list.length}</span>
                </h2>
              )}
              <div className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(270px,1fr))]">
                {list.map((p) => (
                  <ProjectCard key={p.id} p={p} locale={locale} canEdit={canCreate} onFav={toggleFav} onOpen={(id) => router.push(`/projects/${id}/overview`)} onCover={setCover} />
                ))}
              </div>
            </section>
          ))}
          {shown.length === 0 && <p className="text-center text-muted py-16">Aucun projet{q ? " ne correspond à la recherche" : ""}.</p>}
        </div>
      ) : (
      <div className="flex-1 overflow-auto scroll-thin">
        <table className="w-full text-[12.5px] border-separate border-spacing-0">
          <thead className="sticky top-0 bg-surface z-10">
            <tr className="text-left text-[11px] text-muted">
              {["", "Code", "Projet", "Client", "Chef de projet", "Statut", "Début", "Fin prévue", "Avancement", "Tâches", "Critiques", "Retards"].map((h, i) => (
                <th key={i} className="font-semibold px-3 h-8 border-b border-line whitespace-nowrap">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {groups.map(([g, list]) => (
              <GroupRows key={g || "all"} label={g} list={list} locale={locale} onFav={toggleFav} onOpen={(id) => router.push(`/projects/${id}/overview`)} />
            ))}
          </tbody>
        </table>
        {shown.length === 0 && <p className="text-center text-muted py-16">Aucun projet{q ? " ne correspond à la recherche" : ""}.</p>}
      </div>
      )}
      <CreateProjectDialog open={open} onOpenChange={setOpen} onCreated={(id) => router.push(`/projects/${id}/mindmap`)} />
    </div>
  );
}

/** Carte projet : image de couverture importée (ou dégradé de la couleur du projet), statut, avancement, échéances. */
function ProjectCard({
  p,
  locale,
  canEdit,
  onFav,
  onOpen,
  onCover,
}: {
  p: ProjectListItem;
  locale: "fr" | "en";
  canEdit: boolean;
  onFav: (id: string) => void;
  onOpen: (id: string) => void;
  onCover: (id: string, v: number | null) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const upload = async (f: File | undefined) => {
    if (!f) return;
    if (!f.type.startsWith("image/")) return toast.error("Choisissez une image (PNG, JPEG, WebP…)");
    setBusy(true);
    const fd = new FormData();
    fd.append("file", f);
    const r = await fetch(`/api/projects/${p.id}/cover`, { method: "POST", body: fd });
    setBusy(false);
    const d = (await r.json().catch(() => ({}))) as { coverVersion?: number; error?: string };
    if (!r.ok) return toast.error(d.error ?? "Import impossible");
    onCover(p.id, d.coverVersion ?? 1);
  };
  const remove = async () => {
    const r = await fetch(`/api/projects/${p.id}/cover`, { method: "DELETE" });
    if (r.ok) onCover(p.id, null);
  };
  const initials =
    p.name
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .split(/[^A-Za-z0-9]+/)
      .filter((w) => w.length > 2 || /^[A-Z0-9]+$/.test(w))
      .slice(0, 3)
      .map((w) => w[0]!.toUpperCase())
      .join("") || p.code.slice(0, 3).toUpperCase();
  return (
    <article
      data-project-card={p.code}
      className={cn(
        "group panel overflow-hidden cursor-pointer flex flex-col transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-[var(--shadow-pop)]",
        drag && "ring-2 ring-[var(--brand)]",
      )}
      onClick={() => onOpen(p.id)}
      onDragOver={(e) => {
        if (!canEdit || !e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setDrag(true);
      }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => {
        if (!canEdit) return;
        e.preventDefault();
        setDrag(false);
        void upload(e.dataTransfer.files[0]);
      }}
    >
      <div className="relative h-[140px] shrink-0 overflow-hidden" style={{ background: `linear-gradient(135deg, ${p.color} 0%, color-mix(in srgb, ${p.color} 55%, #0b0b2a) 100%)` }}>
        {p.coverVersion !== null ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={`/api/projects/${p.id}/cover?v=${p.coverVersion}`} alt="" className="absolute inset-0 size-full object-cover transition-transform duration-500 group-hover:scale-[1.03]" />
        ) : (
          <span className="absolute inset-0 grid place-items-center text-white/85 font-semibold text-[34px] tracking-wider select-none">{initials}</span>
        )}
        <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/45 to-transparent" />
        <span className="absolute left-2.5 top-2.5 chip bg-white/90 text-[#202037] text-[10.5px] font-medium shadow-sm">{STATUS_LABEL[p.status]}</span>
        <button
          className="absolute right-2 top-2 size-7 grid place-items-center rounded-full bg-white/90 shadow-sm hover:bg-white"
          aria-label={p.favorite ? "Retirer des favoris" : "Ajouter aux favoris"}
          onClick={(e) => {
            e.stopPropagation();
            onFav(p.id);
          }}
        >
          <Star className={cn("size-3.5", p.favorite ? "text-warning fill-warning" : "text-[#6b6b80]")} />
        </button>
        <span className="absolute left-3 bottom-2 font-mono text-[11px] text-white/95 drop-shadow">{p.code}</span>
        {canEdit && (
          <div className="absolute right-2 bottom-2 flex gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
            <button
              className="h-7 px-2 rounded-[var(--radius)] bg-white/90 hover:bg-white text-[11px] font-medium text-[#202037] flex items-center gap-1 shadow-sm"
              disabled={busy}
              onClick={(e) => {
                e.stopPropagation();
                input.current?.click();
              }}
              title="Importer une image (ou glisser-déposer une image sur la carte)"
            >
              <ImagePlus className="size-3.5" /> {p.coverVersion !== null ? "Changer" : "Image"}
            </button>
            {p.coverVersion !== null && (
              <button
                className="size-7 grid place-items-center rounded-[var(--radius)] bg-white/90 hover:bg-white text-[#202037] shadow-sm"
                aria-label="Retirer l'image"
                onClick={(e) => {
                  e.stopPropagation();
                  void remove();
                }}
              >
                <Trash2 className="size-3.5" />
              </button>
            )}
            <input
              ref={input}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
              className="hidden"
              aria-label={`Image du projet ${p.code}`}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => {
                void upload(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </div>
        )}
      </div>
      <div className="p-3.5 flex-1 flex flex-col gap-2">
        <div>
          <h3 className="font-semibold text-[14px] leading-snug line-clamp-2">
            <Link href={`/projects/${p.id}/overview`} onClick={(e) => e.stopPropagation()}>
              {p.name}
            </Link>
          </h3>
          <p className="text-[11.5px] text-muted truncate">{[p.clientName, p.managerName].filter(Boolean).join(" · ") || "\u00a0"}</p>
        </div>
        <div className="flex items-center gap-2 mt-auto">
          <ProgressBar value={p.progress} className="flex-1" />
          <span className="tabular text-[11px] text-fg-2 w-9 text-right">{p.progress} %</span>
        </div>
        <div className="flex items-center gap-2 text-[11px] text-muted">
          <CalendarDays className="size-3.5 shrink-0" />
          <span className="tabular">
            {formatWall(p.startDate, false, locale)} → {formatWall(p.finishDate, false, locale) || "—"}
          </span>
          <span className="ml-auto flex items-center gap-2">
            <span title="Tâches">{p.taskCount} {p.taskCount > 1 ? "tâches" : "tâche"}</span>
            {p.criticalCount > 0 && (
              <span className="flex items-center gap-0.5 text-danger" title="Tâches critiques">
                <Zap className="size-3" />
                {p.criticalCount}
              </span>
            )}
            {p.lateCount > 0 && (
              <span className="flex items-center gap-0.5 text-warning" title="Tâches en retard">
                <AlertTriangle className="size-3" />
                {p.lateCount}
              </span>
            )}
          </span>
        </div>
      </div>
    </article>
  );
}

function GroupRows({ label, list, locale, onFav, onOpen }: { label: string; list: ProjectListItem[]; locale: "fr" | "en"; onFav: (id: string) => void; onOpen: (id: string) => void }) {
  return (
    <>
      {label && (
        <tr>
          <td colSpan={12} className="px-3 h-8 bg-surface-2 border-b border-line font-semibold text-[12px]">
            {label} <span className="text-muted font-normal">· {list.length}</span>
          </td>
        </tr>
      )}
      {list.map((p) => (
        <tr key={p.id} className="hover:bg-surface-2 cursor-pointer" onClick={() => onOpen(p.id)}>
          <td className="px-3 h-9 border-b border-line/70 w-8">
            <button
              onClick={(e) => {
                e.stopPropagation();
                onFav(p.id);
              }}
              aria-label="Favori"
            >
              <Star className={cn("size-3.5", p.favorite ? "text-warning fill-warning" : "text-muted")} />
            </button>
          </td>
          <td className="px-3 border-b border-line/70 font-mono text-[11.5px]">
            <span className="inline-block size-2 rounded-sm mr-2 align-middle" style={{ background: p.color }} />
            {p.code}
          </td>
          <td className="px-3 border-b border-line/70 font-medium">
            <Link href={`/projects/${p.id}/overview`} onClick={(e) => e.stopPropagation()}>
              {p.name}
            </Link>
          </td>
          <td className="px-3 border-b border-line/70 text-fg-2">{p.clientName}</td>
          <td className="px-3 border-b border-line/70 text-fg-2">{p.managerName}</td>
          <td className="px-3 border-b border-line/70">
            <span className="chip bg-surface-2 text-fg-2">{STATUS_LABEL[p.status]}</span>
          </td>
          <td className="px-3 border-b border-line/70 tabular text-fg-2">{formatWall(p.startDate, false, locale)}</td>
          <td className="px-3 border-b border-line/70 tabular">{formatWall(p.finishDate, false, locale)}</td>
          <td className="px-3 border-b border-line/70 w-40">
            <div className="flex items-center gap-2">
              <ProgressBar value={p.progress} className="flex-1" />
              <span className="tabular text-[11px] text-muted w-8 text-right">{p.progress} %</span>
            </div>
          </td>
          <td className="px-3 border-b border-line/70 tabular text-fg-2">{p.taskCount}</td>
          <td className="px-3 border-b border-line/70 tabular text-danger">{p.criticalCount || ""}</td>
          <td className="px-3 border-b border-line/70 tabular text-warning">{p.lateCount || ""}</td>
        </tr>
      ))}
    </>
  );
}

export function CreateProjectDialog({ open, onOpenChange, onCreated }: { open: boolean; onOpenChange: (o: boolean) => void; onCreated: (id: string) => void }) {
  const { expert } = useUI();
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [codeTouched, setCodeTouched] = useState(false);
  // Code proposé automatiquement à partir du nom (modifiable).
  const autoCode = (n: string) =>
    n
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toUpperCase()
      .replace(/[^A-Z0-9 ]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length > 2)
      .slice(0, 3)
      .map((w) => w.slice(0, 4))
      .join("-")
      .slice(0, 16) || "PROJET";
  const today = new Date();
  const monday = new Date(today.getFullYear(), today.getMonth(), today.getDate() + ((8 - today.getDay()) % 7 || 7));
  const iso = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, "0")}-${String(monday.getDate()).padStart(2, "0")}`;
  const submit = async (form: FormData): Promise<void> => {
    setBusy(true);
    const budget = String(form.get("budget") ?? "").trim();
    const res = await fetch("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code: form.get("code"),
        name: form.get("name"),
        clientName: String(form.get("client") ?? "").trim() || undefined,
        startDate: form.get("startDate"),
        description: form.get("description") || undefined,
        budget: budget ? Number(budget) : null,
        color: form.get("color") || undefined,
      }),
    });
    setBusy(false);
    const d = (await res.json().catch(() => ({}))) as { id?: string; error?: string };
    if (!res.ok || !d.id) {
      toast.error(d.error ?? "Création impossible");
      return;
    }
    onOpenChange(false);
    onCreated(d.id);
  };
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-black/25 z-50" />
        <Dialog.Content className="fixed left-1/2 top-[14%] -translate-x-1/2 w-[480px] max-w-[94vw] z-50 panel shadow-[var(--shadow-pop)] p-5 animate-in">
          <Dialog.Title className="font-semibold text-[15px] mb-1">Nouveau projet</Dialog.Title>
          <Dialog.Description className="text-muted mb-4">Le projet s'ouvre dans le Mind Map pour construire le WBS au clavier.</Dialog.Description>
          <form action={submit} className="grid grid-cols-2 gap-3">
            <div className="col-span-2">
              <label className="label">Nom</label>
              <input
                name="name"
                required
                maxLength={200}
                autoFocus
                className="input"
                placeholder="Migration SCADA ligne 3"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (!codeTouched) setCode(autoCode(e.target.value));
                }}
              />
            </div>
            <div>
              <label className="label">Code (proposé automatiquement)</label>
              <input
                name="code"
                required
                maxLength={24}
                className="input font-mono uppercase"
                placeholder="P-2027-01"
                value={code}
                onChange={(e) => {
                  setCode(e.target.value.toUpperCase());
                  setCodeTouched(true);
                }}
              />
            </div>
            <div>
              <label className="label">Date de début</label>
              <input name="startDate" type="date" required defaultValue={iso} className="input" />
            </div>
            <div>
              <label className="label">Client</label>
              <input name="client" maxLength={200} className="input" />
            </div>
            {expert && (
            <div className="grid grid-cols-[1fr_44px] gap-2">
              <div>
                <label className="label">Budget (€)</label>
                <input name="budget" type="number" min={0} step={100} className="input" />
              </div>
              <div>
                <label className="label">Couleur</label>
                <input name="color" type="color" defaultValue="#3434E8" className="input p-0.5" />
              </div>
            </div>
            )}
            {expert && (
              <div className="col-span-2">
                <label className="label">Description</label>
                <textarea name="description" className="input h-16 py-1.5" />
              </div>
            )}
            <div className="col-span-2 flex justify-end gap-2 mt-1">
              <Dialog.Close className="btn-ghost">Annuler</Dialog.Close>
              <button className="btn-primary" disabled={busy}>
                Créer le projet
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
