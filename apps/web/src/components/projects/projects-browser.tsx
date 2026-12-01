"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { Archive, FolderPlus, Layers, Search, Star } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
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
        {canCreate && (
          <button className="btn-primary ml-auto" onClick={() => setOpen(true)}>
            <FolderPlus className="size-3.5" /> Nouveau projet
          </button>
        )}
      </header>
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
      <CreateProjectDialog open={open} onOpenChange={setOpen} onCreated={(id) => router.push(`/projects/${id}/mindmap`)} />
    </div>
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
