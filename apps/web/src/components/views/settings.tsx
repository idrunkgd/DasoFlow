"use client";

import { Archive, Copy, Download, LayoutTemplate, Save, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useUI } from "@/components/providers";
import { useProject } from "@/lib/client/store";
import { DEFAULT_STRUCTURE, type ProjectStructure } from "@/lib/model";
import type { ProjectSnapshot } from "@/lib/model";

interface Baseline {
  index: number;
  name: string;
  createdAt: string;
}

function Section({ title, children, desc }: { title: string; desc?: string; children: React.ReactNode }) {
  return (
    <section className="panel p-4">
      <h2 className="font-semibold">{title}</h2>
      {desc && <p className="text-muted text-[12px] mb-3">{desc}</p>}
      <div className={desc ? "" : "mt-3"}>{children}</div>
    </section>
  );
}

export function ProjectSettings() {
  const { expert } = useUI();
  const router = useRouter();
  const snap = useProject((s) => s.snap)!;
  const replace = useProject((s) => s.replaceSnapshot);
  const canManage = useProject((s) => s.caps.includes("manage"));
  const canPlan = useProject((s) => s.caps.includes("plan"));
  const p = snap.project;
  const [form, setForm] = useState({ name: p.name, code: p.code, description: p.description, startDate: p.startDate.slice(0, 10), statusDate: p.statusDate?.slice(0, 10) ?? "", status: p.status, color: p.color, budget: p.budget?.toString() ?? "", calendarId: p.calendarId });
  const [baselines, setBaselines] = useState<Baseline[]>([]);
  const [blName, setBlName] = useState("Baseline initiale");
  const [blIndex, setBlIndex] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);

  const loadBaselines = useCallback(async () => {
    const r = await fetch(`/api/projects/${p.id}/baselines`);
    if (r.ok) {
      const d = (await r.json()) as { baselines: Baseline[] };
      setBaselines(d.baselines);
      const free = Array.from({ length: 11 }, (_, i) => i).find((i) => !d.baselines.some((b) => b.index === i));
      setBlIndex(free ?? 10);
    }
  }, [p.id]);
  useEffect(() => void loadBaselines(), [loadBaselines]);

  const patch = async (body: Record<string, unknown>) => {
    const r = await fetch(`/api/projects/${p.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const d = (await r.json().catch(() => ({}))) as { snapshot?: ProjectSnapshot; error?: string };
    if (!r.ok || !d.snapshot) return toast.error(d.error ?? "Enregistrement impossible");
    replace(d.snapshot);
    toast.success("Paramètres enregistrés");
  };

  const save = () =>
    patch({
      name: form.name,
      code: form.code,
      description: form.description,
      startDate: form.startDate,
      statusDate: form.statusDate || null,
      status: form.status,
      color: form.color,
      budget: form.budget ? Number(form.budget) : null,
      calendarId: form.calendarId,
    });

  const saveBaseline = async () => {
    const r = await fetch(`/api/projects/${p.id}/baselines`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ index: blIndex, name: blName }) });
    if (!r.ok) return toast.error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? "Échec");
    toast.success(`Baseline ${blIndex} enregistrée`);
    void loadBaselines();
  };

  const importFile = async (f: File | undefined) => {
    if (!f) return;
    const fd = new FormData();
    fd.append("file", f);
    const t = toast.loading(`Import de ${f.name}…`);
    const r = await fetch(`/api/projects/${p.id}/import`, { method: "POST", body: fd });
    const d = (await r.json().catch(() => ({}))) as { snapshot?: ProjectSnapshot; imported?: number; links?: number; warnings?: string[]; error?: string };
    toast.dismiss(t);
    if (!r.ok || !d.snapshot) return toast.error(d.error ?? "Import impossible");
    replace(d.snapshot);
    toast.success(`${d.imported} tâches et ${d.links} liens importés${d.warnings?.length ? ` (${d.warnings.length} avertissement(s))` : ""}`);
    if (fileRef.current) fileRef.current.value = "";
  };

  const duplicate = async (asTemplate: boolean) => {
    const code = window.prompt(asTemplate ? "Code du modèle" : "Code du nouveau projet", `${p.code}-${asTemplate ? "MOD" : "COPIE"}`);
    if (!code) return;
    const name = window.prompt("Nom", asTemplate ? `Modèle — ${p.name}` : `${p.name} (copie)`);
    if (!name) return;
    const r = await fetch(`/api/projects/${p.id}/duplicate`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code, name, startDate: form.startDate, asTemplate }) });
    const d = (await r.json().catch(() => ({}))) as { id?: string; error?: string };
    if (!r.ok || !d.id) return toast.error(d.error ?? "Duplication impossible");
    router.push(`/projects/${d.id}/gantt`);
  };

  const f = (k: keyof typeof form) => ({ value: form[k], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setForm({ ...form, [k]: e.target.value }) });

  return (
    <div className="flex-1 overflow-auto scroll-thin">
      <div className="max-w-[980px] mx-auto p-4 space-y-4">
        <Section title="Projet">
          <fieldset disabled={!canManage} className="grid grid-cols-2 gap-3">
            <label>
              <span className="label">Nom</span>
              <input className="input" {...f("name")} />
            </label>
            <label>
              <span className="label">Code</span>
              <input className="input font-mono" {...f("code")} />
            </label>
            <label className="col-span-2">
              <span className="label">Description</span>
              <textarea className="input h-16 py-1.5" {...f("description")} />
            </label>
            <label>
              <span className="label">Date de début (recalcule tout le planning)</span>
              <input type="date" className="input" {...f("startDate")} />
            </label>
            {expert && (
              <label>
                <span className="label">Date d'état (Status Date)</span>
                <input type="date" className="input" {...f("statusDate")} />
              </label>
            )}
            <label>
              <span className="label">Statut</span>
              <select className="input" {...f("status")}>
                <option value="DRAFT">Brouillon</option>
                <option value="ACTIVE">Actif</option>
                <option value="ON_HOLD">En pause</option>
                <option value="COMPLETED">Terminé</option>
                <option value="CANCELLED">Annulé</option>
              </select>
            </label>
            {expert && (
            <label>
              <span className="label">Calendrier du projet</span>
              <select className="input" {...f("calendarId")}>
                {snap.calendars
                  .filter((c) => !snap.resources.some((r) => r.calendarId === c.id))
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </select>
            </label>
            )}
            {expert && (
              <label>
                <span className="label">Budget ({p.currency})</span>
                <input type="number" min={0} className="input" {...f("budget")} />
              </label>
            )}
            <label>
              <span className="label">Couleur</span>
              <input type="color" className="input p-0.5 w-16" {...f("color")} />
            </label>
            <div className="col-span-2 flex justify-end">
              <button className="btn-primary" onClick={() => void save()}>
                <Save className="size-3.5" /> Enregistrer
              </button>
            </div>
          </fieldset>
        </Section>

        <StructureSection canEdit={canManage} onSave={(structure) => patch({ structure })} />

        {expert && (
        <Section title="Baselines" desc="Instantanés immuables des dates, durées, travail, coûts et affectations. La baseline 0 est affichée dans le Gantt et le tableau de bord.">
          <ul className="mb-3 divide-y divide-line border border-line rounded">
            {baselines.map((b) => (
              <li key={b.index} className="flex items-center gap-3 px-3 h-9">
                <span className="font-mono text-[11.5px] w-8">#{b.index}</span>
                <span className="flex-1">{b.name}</span>
                <span className="text-muted text-[11.5px]">{new Date(b.createdAt).toLocaleString("fr-BE")}</span>
                {canManage && (
                  <button
                    className="btn-ghost h-6 text-danger"
                    onClick={async () => {
                      if (!window.confirm(`Supprimer définitivement la baseline ${b.index} ?`)) return;
                      await fetch(`/api/projects/${p.id}/baselines?index=${b.index}`, { method: "DELETE" });
                      void loadBaselines();
                    }}
                  >
                    Supprimer
                  </button>
                )}
              </li>
            ))}
            {baselines.length === 0 && <li className="px-3 h-9 flex items-center text-muted">Aucune baseline.</li>}
          </ul>
          {canManage && (
            <div className="flex gap-2">
              <select className="input w-20" value={blIndex} onChange={(e) => setBlIndex(Number(e.target.value))}>
                {Array.from({ length: 11 }, (_, i) => i)
                  .filter((i) => !baselines.some((b) => b.index === i))
                  .map((i) => (
                    <option key={i} value={i}>
                      {i}
                    </option>
                  ))}
              </select>
              <input className="input" value={blName} onChange={(e) => setBlName(e.target.value)} />
              <button className="btn-primary" onClick={() => void saveBaseline()}>
                Enregistrer la baseline
              </button>
            </div>
          )}
        </Section>
        )}

        <Section title="Import / export" desc="L'import ajoute les tâches à la fin du projet en préservant hiérarchie, durées, dépendances, ressources et affectations lorsque le format les contient. Le format binaire .mpp n'est pas pris en charge : enregistrez en XML depuis MS Project.">
          <div className="flex flex-wrap gap-2 mb-3">
            {(
              [
                ["xlsx", "Excel"],
                ["csv", "CSV"],
                ["xml", "MS Project XML"],
                ["opml", "OPML"],
                ["json", "JSON"],
              ] as const
            ).map(([k, l]) => (
              <a key={k} className="btn-outline" href={`/api/projects/${p.id}/export?format=${k}`}>
                <Download className="size-3.5" /> {l}
              </a>
            ))}
          </div>
          {canPlan && (
            <>
              <input ref={fileRef} type="file" accept=".xml,.csv,.xlsx,.opml,.mm,.xmind" className="hidden" onChange={(e) => void importFile(e.target.files?.[0])} />
              <button className="btn-outline" onClick={() => fileRef.current?.click()}>
                <Upload className="size-3.5" /> Importer (.xml MS Project, .xlsx, .csv, .opml, .mm FreeMind, .xmind)
              </button>
            </>
          )}
        </Section>

        <Members />

        {canManage && (
          <Section title="Cycle de vie">
            <div className="flex flex-wrap gap-2">
              <button className="btn-outline" onClick={() => void duplicate(false)}>
                <Copy className="size-3.5" /> Dupliquer le projet
              </button>
              <button className="btn-outline" onClick={() => void duplicate(true)}>
                <LayoutTemplate className="size-3.5" /> Enregistrer comme modèle
              </button>
              <button className="btn-outline" onClick={() => void patch({ archived: !p.archived })}>
                <Archive className="size-3.5" /> {p.archived ? "Désarchiver" : "Archiver"}
              </button>
            </div>
          </Section>
        )}
      </div>
    </div>
  );
}

const ROLES: Record<string, string> = { PM: "Chef de projet", TEAM_LEADER: "Team Leader", COLLABORATOR: "Collaborateur", VIEWER: "Lecteur", EXTERNAL: "Client externe" };

function Members() {
  const snap = useProject((s) => s.snap)!;
  const refresh = useProject((s) => s.refresh);
  const canManage = useProject((s) => s.caps.includes("manage"));
  const [users, setUsers] = useState<{ id: string; name: string; email: string }[]>([]);
  const [pick, setPick] = useState("");
  const [role, setRole] = useState("COLLABORATOR");
  useEffect(() => {
    if (canManage) void fetch("/api/users").then(async (r) => r.ok && setUsers(((await r.json()) as { users: typeof users }).users));
  }, [canManage]);
  const set = async (userId: string, r: string | null) => {
    const res = await fetch(`/api/projects/${snap.project.id}/members`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ userId, role: r }) });
    if (!res.ok) return toast.error("Modification impossible");
    await refresh();
  };
  return (
    <Section title="Membres" desc="Les permissions sont vérifiées côté serveur. Les clients externes ne voient que les projets de leur client, en lecture seule, sans coûts.">
      <ul className="divide-y divide-line border border-line rounded mb-3">
        {snap.members.map((m) => (
          <li key={m.userId} className="flex items-center gap-3 px-3 h-9">
            <span className="flex-1">{m.name}</span>
            <span className="text-muted text-[11.5px]">{m.email}</span>
            <select className="input h-7 w-40" disabled={!canManage} value={m.role} onChange={(e) => void set(m.userId, e.target.value)}>
              {Object.entries(ROLES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            {canManage && (
              <button className="btn-ghost h-6" onClick={() => void set(m.userId, null)}>
                Retirer
              </button>
            )}
          </li>
        ))}
      </ul>
      {canManage && (
        <div className="flex gap-2">
          <select className="input" value={pick} onChange={(e) => setPick(e.target.value)}>
            <option value="">Ajouter un membre…</option>
            {users
              .filter((u) => !snap.members.some((m) => m.userId === u.id))
              .map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} — {u.email}
                </option>
              ))}
          </select>
          <select className="input w-48" value={role} onChange={(e) => setRole(e.target.value)}>
            {Object.entries(ROLES).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <button className="btn-primary" disabled={!pick} onClick={() => void set(pick, role).then(() => setPick(""))}>
            Ajouter
          </button>
        </div>
      )}
    </Section>
  );
}


/** Structure du WBS : nom de chaque niveau et niveau des tâches (cartes du Kanban). */
function StructureSection({ canEdit, onSave }: { canEdit: boolean; onSave: (s: ProjectStructure) => Promise<unknown> }) {
  const st = useProject((s) => s.snap!.project.structure);
  const maxLevel = useProject((s) => Math.max(1, ...s.snap!.tasks.map((t) => t.outlineLevel)));
  const [levels, setLevels] = useState(st.levels);
  const [taskLevel, setTaskLevel] = useState(st.taskLevel);
  useEffect(() => {
    setLevels(st.levels);
    setTaskLevel(st.taskLevel);
  }, [st]);
  const dirty = JSON.stringify({ levels, taskLevel }) !== JSON.stringify(st);
  const valid = levels.every((l) => l.trim()) && taskLevel <= levels.length;

  return (
    <Section
      title="Structure du projet"
      desc="Chaque niveau du Mind Map correspond à un type d'élément. Le Kanban affiche par défaut les éléments à partir du niveau des tâches (avec leurs sous-niveaux), même si les niveaux supérieurs n'ont pas encore de contenu."
    >
      <div className="space-y-1.5 max-w-[520px]" role="group" aria-label="Noms des niveaux">
        {levels.map((l, i) => (
          <div key={i} className="flex items-center gap-2">
            <span className="w-[70px] text-[12px] text-muted">Niveau {i + 1}</span>
            <input
              className="input h-8 flex-1"
              value={l}
              disabled={!canEdit}
              aria-label={`Nom du niveau ${i + 1}`}
              onChange={(e) => setLevels(levels.map((x, j) => (j === i ? e.target.value : x)))}
            />
            <label className="flex items-center gap-1.5 text-[12px] whitespace-nowrap w-[150px]">
              <input type="radio" name="task-level" checked={taskLevel === i + 1} disabled={!canEdit} onChange={() => setTaskLevel(i + 1)} />
              {taskLevel === i + 1 ? <span className="font-medium text-brand">Niveau des tâches</span> : <span className="text-muted">Niveau des tâches</span>}
            </label>
          </div>
        ))}
        {canEdit && (
          <div className="flex items-center gap-2 pt-1">
            <button className="btn-ghost" disabled={levels.length >= 10} onClick={() => setLevels([...levels, `Niveau ${levels.length + 1}`])}>
              + Ajouter un niveau
            </button>
            <button
              className="btn-ghost"
              disabled={levels.length <= 1}
              onClick={() => {
                setLevels(levels.slice(0, -1));
                setTaskLevel(Math.min(taskLevel, levels.length - 1));
              }}
            >
              Retirer le dernier
            </button>
            <button
              className="btn-ghost"
              onClick={() => {
                setLevels(DEFAULT_STRUCTURE.levels);
                setTaskLevel(DEFAULT_STRUCTURE.taskLevel);
              }}
            >
              Valeurs par défaut
            </button>
            <button className="btn-primary ml-auto" disabled={!dirty || !valid} onClick={() => void onSave({ levels: levels.map((l) => l.trim()), taskLevel })}>
              <Save className="size-3.5" /> Enregistrer
            </button>
          </div>
        )}
        {maxLevel > levels.length && (
          <p className="text-[11.5px] text-muted">
            Le projet descend jusqu&apos;au niveau {maxLevel} : les niveaux au-delà du {levels.length}
            <sup>e</sup> prennent le nom « {levels[levels.length - 1]} ».
          </p>
        )}
      </div>
    </Section>
  );
}
