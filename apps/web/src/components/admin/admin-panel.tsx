"use client";

import { CalendarDays, History, Plus, Trash2, UserPlus, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

interface U {
  id: string;
  email: string;
  name: string;
  role: string;
  active: boolean;
  clientId: string | null;
  lastLoginAt: string | null;
}
interface Cal {
  id: string;
  name: string;
  isDefault: boolean;
  baseId: string | null;
  exceptions: { id: string; name: string; start: string; end: string; working: boolean }[];
}

const ROLES: Record<string, string> = { ADMIN: "Administrateur", PM: "Chef de projet", TEAM_LEADER: "Team Leader", COLLABORATOR: "Collaborateur", VIEWER: "Lecteur", EXTERNAL: "Client externe" };

async function call(url: string, method: string, body: unknown) {
  const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) {
    toast.error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? "Opération impossible");
    return false;
  }
  return true;
}

export function AdminPanel({ me, users, clients, calendars, logs }: { me: string; users: U[]; clients: { id: string; name: string }[]; calendars: Cal[]; logs: { id: string; action: string; entity: string; createdAt: string; userName: string | null; projectCode: string | null }[] }) {
  const router = useRouter();
  const [tab, setTab] = useState<"users" | "calendars" | "audit">("users");
  const [nu, setNu] = useState({ email: "", name: "", role: "COLLABORATOR", password: "", clientId: "" });
  const [calId, setCalId] = useState(calendars.find((c) => c.isDefault)?.id ?? calendars[0]?.id ?? "");
  const [ex, setEx] = useState({ name: "", start: "", end: "", working: false });
  const cal = calendars.find((c) => c.id === calId);

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <header className="h-11 shrink-0 border-b border-line bg-surface flex items-center gap-1 px-4">
        <h1 className="font-semibold text-[14px] mr-4">Administration</h1>
        {(
          [
            ["users", "Utilisateurs", Users],
            ["calendars", "Calendriers", CalendarDays],
            ["audit", "Journal d'audit", History],
          ] as const
        ).map(([k, l, I]) => (
          <button key={k} className={cn("btn h-7", tab === k ? "bg-brand-soft text-brand" : "text-fg-2 hover:bg-surface-2")} onClick={() => setTab(k)}>
            <I className="size-3.5" /> {l}
          </button>
        ))}
      </header>
      <div className="flex-1 overflow-auto scroll-thin p-4">
        {tab === "users" && (
          <div className="space-y-4 max-w-[1100px]">
            <section className="panel p-3">
              <h2 className="font-semibold mb-2 flex items-center gap-2">
                <UserPlus className="size-4" /> Nouvel utilisateur
              </h2>
              <div className="grid grid-cols-[1.4fr_1fr_160px_160px_1fr_auto] gap-2">
                <input className="input" placeholder="E-mail" type="email" value={nu.email} onChange={(e) => setNu({ ...nu, email: e.target.value })} />
                <input className="input" placeholder="Nom" value={nu.name} onChange={(e) => setNu({ ...nu, name: e.target.value })} />
                <select className="input" value={nu.role} onChange={(e) => setNu({ ...nu, role: e.target.value })}>
                  {Object.entries(ROLES).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
                <select className="input" value={nu.clientId} disabled={nu.role !== "EXTERNAL"} onChange={(e) => setNu({ ...nu, clientId: e.target.value })}>
                  <option value="">Client…</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <input className="input" placeholder="Mot de passe initial (10+ car.)" type="password" value={nu.password} onChange={(e) => setNu({ ...nu, password: e.target.value })} />
                <button
                  className="btn-primary"
                  onClick={async () => {
                    if (await call("/api/admin/users", "POST", { ...nu, clientId: nu.clientId || null })) {
                      setNu({ email: "", name: "", role: "COLLABORATOR", password: "", clientId: "" });
                      router.refresh();
                    }
                  }}
                >
                  Créer
                </button>
              </div>
            </section>
            <table className="w-full panel text-[12.5px] border-separate border-spacing-0 overflow-hidden">
              <thead>
                <tr className="text-left text-[11px] text-muted">
                  {["Nom", "E-mail", "Rôle", "Client", "Dernière connexion", "Actif", ""].map((h, i) => (
                    <th key={i} className="font-semibold px-3 h-8 border-b border-line">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="px-3 h-10 border-b border-line/70 font-medium">{u.name}</td>
                    <td className="px-3 border-b border-line/70 text-fg-2">{u.email}</td>
                    <td className="px-3 border-b border-line/70">
                      <select className="input h-7" value={u.role} disabled={u.id === me} onChange={async (e) => (await call("/api/admin/users", "PATCH", { id: u.id, role: e.target.value })) && router.refresh()}>
                        {Object.entries(ROLES).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-3 border-b border-line/70 text-fg-2">{clients.find((c) => c.id === u.clientId)?.name ?? ""}</td>
                    <td className="px-3 border-b border-line/70 text-fg-2 tabular">{u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString("fr-BE") : "—"}</td>
                    <td className="px-3 border-b border-line/70">
                      <input type="checkbox" checked={u.active} disabled={u.id === me} onChange={async (e) => (await call("/api/admin/users", "PATCH", { id: u.id, active: e.target.checked })) && router.refresh()} />
                    </td>
                    <td className="px-3 border-b border-line/70">
                      <button
                        className="btn-ghost h-6"
                        onClick={async () => {
                          const pw = window.prompt(`Nouveau mot de passe pour ${u.name} (10 caractères min., lettres et chiffres)`);
                          if (pw && (await call("/api/admin/users", "PATCH", { id: u.id, password: pw }))) toast.success("Mot de passe modifié, sessions révoquées");
                        }}
                      >
                        Réinitialiser le mot de passe
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === "calendars" && (
          <div className="grid grid-cols-[260px_1fr] gap-4 max-w-[1100px]">
            <div className="panel p-2 space-y-0.5 self-start">
              {calendars.map((c) => (
                <button key={c.id} className={cn("w-full text-left px-2 h-8 rounded text-[12.5px]", calId === c.id ? "bg-brand-soft text-brand" : "hover:bg-surface-2")} onClick={() => setCalId(c.id)}>
                  {c.name} {c.isDefault && <span className="text-[10.5px] text-muted">(défaut)</span>}
                </button>
              ))}
              <button
                className="btn-ghost w-full justify-start"
                onClick={async () => {
                  const name = window.prompt("Nom du calendrier (ex. ressource, équipe de nuit)");
                  if (name && (await call("/api/calendars", "POST", { action: "createCalendar", name, baseId: calendars.find((c) => c.isDefault)?.id ?? null }))) router.refresh();
                }}
              >
                <Plus className="size-3.5" /> Nouveau calendrier (basé sur le défaut)
              </button>
            </div>
            {cal && (
              <section className="panel p-3">
                <h2 className="font-semibold mb-1">{cal.name}</h2>
                <p className="text-muted text-[12px] mb-3">
                  {cal.baseId ? "Hérite des horaires et fériés du calendrier par défaut ; ajoutez ici congés et absences." : "Lundi–vendredi 08:00–12:00 / 13:00–17:00, fériés légaux belges."}
                </p>
                <div className="grid grid-cols-[1fr_140px_140px_auto_auto] gap-2 mb-3">
                  <input className="input" placeholder="Libellé (congé, férié, arrêt…)" value={ex.name} onChange={(e) => setEx({ ...ex, name: e.target.value })} />
                  <input className="input" type="date" value={ex.start} onChange={(e) => setEx({ ...ex, start: e.target.value, end: ex.end || e.target.value })} />
                  <input className="input" type="date" value={ex.end} onChange={(e) => setEx({ ...ex, end: e.target.value })} />
                  <label className="flex items-center gap-1 text-[12px] whitespace-nowrap">
                    <input type="checkbox" checked={ex.working} onChange={(e) => setEx({ ...ex, working: e.target.checked })} /> Jour travaillé
                  </label>
                  <button
                    className="btn-primary"
                    disabled={!ex.start || !ex.end}
                    onClick={async () => {
                      if (await call("/api/calendars", "POST", { action: "addException", calendarId: cal.id, ...ex })) {
                        setEx({ name: "", start: "", end: "", working: false });
                        router.refresh();
                      }
                    }}
                  >
                    Ajouter
                  </button>
                </div>
                <ul className="divide-y divide-line border border-line rounded max-h-[460px] overflow-y-auto scroll-thin">
                  {cal.exceptions.map((e) => (
                    <li key={e.id} className="flex items-center gap-3 px-3 h-8 text-[12.5px]">
                      <span className="tabular w-48">
                        {e.start}
                        {e.end !== e.start ? ` → ${e.end}` : ""}
                      </span>
                      <span className="flex-1">{e.name}</span>
                      <span className="text-muted text-[11px]">{e.working ? "travaillé" : "chômé"}</span>
                      <button className="btn-icon" aria-label="Supprimer" onClick={async () => (await call("/api/calendars", "POST", { action: "deleteException", id: e.id })) && router.refresh()}>
                        <Trash2 className="size-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        )}

        {tab === "audit" && (
          <table className="w-full max-w-[1100px] panel text-[12.5px] border-separate border-spacing-0">
            <thead>
              <tr className="text-left text-[11px] text-muted">
                {["Date", "Utilisateur", "Projet", "Action"].map((h) => (
                  <th key={h} className="font-semibold px-3 h-8 border-b border-line">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {logs.map((l) => (
                <tr key={l.id}>
                  <td className="px-3 h-8 border-b border-line/70 tabular text-fg-2">{new Date(l.createdAt).toLocaleString("fr-BE")}</td>
                  <td className="px-3 border-b border-line/70">{l.userName}</td>
                  <td className="px-3 border-b border-line/70 font-mono text-[11.5px]">{l.projectCode}</td>
                  <td className="px-3 border-b border-line/70 font-mono text-[11.5px]">{l.action}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
