"use client";

import { AlertTriangle, Loader2, Plus, Save, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

interface Res {
  id: string;
  name: string;
  initials: string;
  type: "WORK" | "MATERIAL" | "EQUIPMENT" | "CONTRACTOR";
  jobTitle: string;
  department: string;
  skills: string[];
  maxUnits: number;
  costPerHour: number | null;
  calendarId: string | null;
  userId: string | null;
  color: string;
  active: boolean;
}

interface Load {
  fromDay: number;
  weeks: number;
  rows: { resourceId: string; weeks: Record<number, { work: number; cap: number; byProject: Record<string, number> }> }[];
  projectCodes: Record<string, string>;
}

const TYPES: Record<Res["type"], string> = { WORK: "Humaine", MATERIAL: "Matériel", EQUIPMENT: "Équipement", CONTRACTOR: "Prestataire" };

export function ResourcePool({ resources, calendars, users, load, canEdit }: { resources: Res[]; calendars: { id: string; name: string }[]; users: { id: string; name: string }[]; load: Load; canEdit: boolean }) {
  const router = useRouter();
  const [edit, setEditState] = useState<Partial<Res> | null>(null);
  const [del, setDel] = useState<null | "loading" | { tasks: number; actualWorkMin: number; projects: { id: string; name: string; code: string; tasks: number }[] }>(null);
  const [deleting, setDeleting] = useState(false);
  const setEdit = (e: Partial<Res> | null) => {
    setEditState(e);
    if (!e || e.id !== edit?.id) setDel(null);
  };

  const askDelete = async () => {
    if (!edit?.id) return;
    setDel("loading");
    const r = await fetch(`/api/resources/${edit.id}`);
    if (!r.ok) {
      setDel(null);
      return toast.error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? "Suppression impossible");
    }
    setDel(await r.json());
  };

  const confirmDelete = async () => {
    if (!edit?.id) return;
    setDeleting(true);
    const r = await fetch(`/api/resources/${edit.id}`, { method: "DELETE" });
    setDeleting(false);
    if (!r.ok) return toast.error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? "Suppression impossible");
    toast.success(`« ${edit.name} » supprimée`);
    setEdit(null);
    router.refresh();
  };
  const weeks = Array.from({ length: load.weeks }, (_, i) => load.fromDay + i * 7);

  const save = async () => {
    if (!edit) return;
    const r = await fetch("/api/resources", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...edit, skills: edit.skills ?? [], maxUnits: Number(edit.maxUnits ?? 1), costPerHour: edit.costPerHour === undefined || edit.costPerHour === null || String(edit.costPerHour) === "" ? null : Number(edit.costPerHour) }),
    });
    if (!r.ok) return toast.error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? "Enregistrement impossible");
    setEdit(null);
    router.refresh();
  };

  return (
    <div className="flex-1 min-h-0 flex">
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-11 shrink-0 border-b border-line bg-surface flex items-center gap-2 px-4">
          <h1 className="font-semibold text-[14px]">Pool de ressources</h1>
          <span className="text-muted text-[12px]">{resources.length} · charge multiprojet sur {load.weeks} semaines</span>
          {canEdit && (
            <button className="btn-primary ml-auto" onClick={() => setEdit({ type: "WORK", maxUnits: 1, color: "#3434E8", active: true, skills: [] })}>
              <Plus className="size-3.5" /> Nouvelle ressource
            </button>
          )}
        </header>
        <div className="flex-1 overflow-auto scroll-thin bg-surface">
          <table className="border-separate border-spacing-0 text-[12px]">
            <thead className="sticky top-0 bg-surface z-10">
              <tr className="text-[11px] text-muted">
                <th className="sticky left-0 bg-surface z-20 text-left px-3 h-8 border-b border-r border-line font-semibold min-w-[340px]">Ressource</th>
                {weeks.map((w) => {
                  const d = new Date(w * 86_400_000);
                  return (
                    <th key={w} className="h-8 border-b border-line px-1 font-normal min-w-[54px]">
                      {d.getUTCDate()}/{d.getUTCMonth() + 1}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {resources.map((r) => {
                const row = load.rows.find((x) => x.resourceId === r.id);
                const over = row && Object.values(row.weeks).some((c) => c.work > c.cap + 1);
                return (
                  <tr key={r.id} className={cn("hover:bg-surface-2 cursor-pointer", !r.active && "opacity-50")} onClick={() => canEdit && setEdit(r)}>
                    <td className="sticky left-0 bg-surface z-10 px-3 h-10 border-b border-r border-line">
                      <div className="flex items-center gap-2">
                        <span className="size-6 rounded-full grid place-items-center text-[9px] font-semibold text-white shrink-0" style={{ background: r.color }}>
                          {r.initials}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="font-medium truncate">{r.name}</div>
                          <div className="text-[11px] text-muted truncate">
                            {r.jobTitle} · {TYPES[r.type]} · {Math.round(r.maxUnits * 100)} %{r.costPerHour !== null ? ` · ${r.costPerHour} €/h` : ""}
                          </div>
                        </div>
                        {over && <AlertTriangle className="size-3.5 text-danger" aria-label="Surallocation" />}
                      </div>
                    </td>
                    {weeks.map((w) => {
                      const c = row?.weeks[w];
                      const ratio = c && c.cap > 0 ? c.work / c.cap : 0;
                      const tip = c && c.work > 0 ? Object.entries(c.byProject).map(([p, m]) => `${load.projectCodes[p]} : ${Math.round(m / 60)} h`).join("\n") + `\nCapacité : ${Math.round(c.cap / 60)} h` : undefined;
                      return (
                        <td key={w} className="border-b border-line/60 p-0" title={tip}>
                          <div
                            className="h-10 mx-px grid place-items-center tabular text-[11px]"
                            style={{ background: ratio === 0 ? "transparent" : ratio > 1.01 ? `color-mix(in srgb, var(--danger) ${Math.min(85, 40 + (ratio - 1) * 100)}%, transparent)` : `color-mix(in srgb, var(--brand) ${Math.round(10 + ratio * 55)}%, transparent)` }}
                          >
                            {c && c.work > 0 ? `${Math.round(ratio * 100)}%` : ""}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      {edit && (
        <aside className="w-[340px] shrink-0 border-l border-line bg-surface p-3 space-y-2 overflow-y-auto scroll-thin">
          <h3 className="font-semibold">{edit.id ? "Modifier la ressource" : "Nouvelle ressource"}</h3>
          <label className="block">
            <span className="label">Nom</span>
            <input className="input" value={edit.name ?? ""} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label>
              <span className="label">Fonction</span>
              <input className="input" value={edit.jobTitle ?? ""} onChange={(e) => setEdit({ ...edit, jobTitle: e.target.value })} />
            </label>
            <label>
              <span className="label">Département</span>
              <input className="input" value={edit.department ?? ""} onChange={(e) => setEdit({ ...edit, department: e.target.value })} />
            </label>
            <label>
              <span className="label">Type</span>
              <select className="input" value={edit.type} onChange={(e) => setEdit({ ...edit, type: e.target.value as Res["type"] })}>
                {Object.entries(TYPES).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className="label">Capacité max (1 = 100 %)</span>
              <input type="number" step={0.1} min={0.1} className="input" value={edit.maxUnits ?? 1} onChange={(e) => setEdit({ ...edit, maxUnits: Number(e.target.value) })} />
            </label>
            <label>
              <span className="label">Coût horaire (€)</span>
              <input type="number" min={0} className="input" value={edit.costPerHour ?? ""} onChange={(e) => setEdit({ ...edit, costPerHour: e.target.value === "" ? null : Number(e.target.value) })} />
            </label>
            <label>
              <span className="label">Couleur</span>
              <input type="color" className="input p-0.5" value={edit.color ?? "#3434E8"} onChange={(e) => setEdit({ ...edit, color: e.target.value })} />
            </label>
          </div>
          <label className="block">
            <span className="label">Compétences (séparées par des virgules)</span>
            <input className="input" value={(edit.skills ?? []).join(", ")} onChange={(e) => setEdit({ ...edit, skills: e.target.value.split(",").map((s) => s.trim()).filter(Boolean) })} />
          </label>
          <label className="block">
            <span className="label">Calendrier (congés, temps partiel, horaires)</span>
            <select className="input" value={edit.calendarId ?? ""} onChange={(e) => setEdit({ ...edit, calendarId: e.target.value || null })}>
              <option value="">Calendrier du projet</option>
              {calendars.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="label">Compte utilisateur lié (« Mes tâches »)</span>
            <select className="input" value={edit.userId ?? ""} onChange={(e) => setEdit({ ...edit, userId: e.target.value || null })}>
              <option value="">—</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={edit.active ?? true} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} /> Active
          </label>
          {del && del !== "loading" && (
            <div className="rounded-md border border-[var(--danger)]/40 bg-[var(--danger)]/5 p-3 space-y-2 text-[12.5px]" role="alertdialog" aria-label="Confirmer la suppression">
              <p className="font-medium">Supprimer définitivement « {edit.name} » ?</p>
              {del.tasks === 0 ? (
                <p className="text-muted">Cette ressource n&apos;est affectée à aucune tâche.</p>
              ) : (
                <>
                  <p>
                    Elle sera retirée de <b>{del.tasks} tâche{del.tasks > 1 ? "s" : ""}</b>, et les plannings concernés seront recalculés :
                  </p>
                  <ul className="list-disc pl-5 text-muted">
                    {del.projects.map((p) => (
                      <li key={p.id}>
                        {p.code} · {p.name} ({p.tasks} tâche{p.tasks > 1 ? "s" : ""})
                      </li>
                    ))}
                  </ul>
                  {del.actualWorkMin > 0 && <p className="text-[var(--danger)]">Le travail réel déjà saisi pour cette ressource ({Math.round(del.actualWorkMin / 60)} h) sera perdu.</p>}
                  <p className="text-muted">Pour garder l&apos;historique, décochez plutôt « Active ».</p>
                </>
              )}
              <div className="flex justify-end gap-2 pt-1">
                <button className="btn-ghost" onClick={() => setDel(null)}>
                  Annuler
                </button>
                <button className="btn-primary !bg-[var(--danger)] !border-[var(--danger)]" disabled={deleting} onClick={() => void confirmDelete()}>
                  {deleting ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />} Supprimer définitivement
                </button>
              </div>
            </div>
          )}
          <div className="flex justify-end gap-2 pt-1">
            {edit.id && canEdit && !del && (
              <button className="btn-ghost mr-auto text-[var(--danger)]" onClick={() => void askDelete()}>
                <Trash2 className="size-3.5" /> Supprimer
              </button>
            )}
            {del === "loading" && <Loader2 className="size-3.5 animate-spin mr-auto self-center text-muted" />}
            <button className="btn-ghost" onClick={() => setEdit(null)}>
              Annuler
            </button>
            <button className="btn-primary" disabled={!edit.name} onClick={() => void save()}>
              <Save className="size-3.5" /> Enregistrer
            </button>
          </div>
        </aside>
      )}
    </div>
  );
}
