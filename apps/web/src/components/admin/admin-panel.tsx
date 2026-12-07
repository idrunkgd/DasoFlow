"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { CalendarDays, DatabaseBackup, Download, Eye, Loader2, EyeOff, History, KeyRound, Pencil, Plus, RefreshCw, Trash2, UserPlus, Users, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { useUI } from "@/components/providers";
import { cn } from "@/lib/utils";

interface U {
  id: string;
  email: string;
  name: string;
  role: string;
  active: boolean;
  clientId: string | null;
  lastLoginAt: string | null;
  resourceId: string | null;
}
interface Cal {
  id: string;
  name: string;
  isDefault: boolean;
  baseId: string | null;
  exceptions: { id: string; name: string; start: string; end: string; working: boolean }[];
}

/** Les deux groupes proposés par défaut. */
const GROUPS: Record<string, string> = { PM: "Utilisateur", ADMIN: "Administrateur" };
/** Rôles d'organisation avancés (mode expert ou comptes existants). */
const ADVANCED: Record<string, string> = { TEAM_LEADER: "Team Leader (avancé)", COLLABORATOR: "Collaborateur (avancé)", VIEWER: "Lecteur (avancé)", EXTERNAL: "Client externe (avancé)" };
const EMPTY = { email: "", name: "", role: "PM", password: "", clientId: "" };

function RoleSelect({ value, onChange, advanced, disabled, label, small }: { value: string; onChange: (r: string) => void; advanced: boolean; disabled?: boolean; label: string; small?: boolean }) {
  const opts = advanced ? { ...GROUPS, ...ADVANCED } : GROUPS;
  return (
    <select className={cn("input", small && "h-7")} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} aria-label={label}>
      {Object.entries(opts).map(([k, v]) => (
        <option key={k} value={k}>
          {v}
        </option>
      ))}
    </select>
  );
}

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
  const [tab, setTab] = useState<"users" | "calendars" | "backups" | "audit">("users");
  const { expert } = useUI();
  const [nu, setNu] = useState(EMPTY);
  const [editing, setEditing] = useState<U | null>(null);
  const [calName, setCalName] = useState("");
  const [calId, setCalId] = useState(calendars.find((c) => c.isDefault)?.id ?? calendars[0]?.id ?? "");
  const [ex, setEx] = useState({ name: "", start: "", end: "", working: false });
  const cal = calendars.find((c) => c.id === calId);

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      {editing && (
        <EditUserDialog
          user={editing}
          isMe={editing.id === me}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            router.refresh();
          }}
        />
      )}
      <header className="h-11 shrink-0 border-b border-line bg-surface flex items-center gap-1 px-4">
        <h1 className="font-semibold text-[14px] mr-4">Administration</h1>
        {(
          [
            ["users", "Comptes", Users],
            ["calendars", "Calendriers", CalendarDays],
            ["backups", "Sauvegardes", DatabaseBackup],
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
                <UserPlus className="size-4" /> Nouveau compte
              </h2>
              <form
                className="grid grid-cols-[1.4fr_1fr_170px_1fr_auto] gap-2"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (await call("/api/admin/users", "POST", { ...nu, clientId: nu.clientId || null })) {
                    toast.success(`Compte créé pour ${nu.name}, avec sa ressource pour l'affecter aux tâches. Communiquez-lui son e-mail et son mot de passe initial.`);
                    setNu(EMPTY);
                    router.refresh();
                  }
                }}
              >
                <input className="input" placeholder="E-mail" type="email" required value={nu.email} onChange={(e) => setNu({ ...nu, email: e.target.value })} aria-label="E-mail" />
                <input className="input" placeholder="Nom et prénom" required value={nu.name} onChange={(e) => setNu({ ...nu, name: e.target.value })} aria-label="Nom" />
                <RoleSelect value={nu.role} onChange={(role) => setNu({ ...nu, role })} advanced={expert} label="Groupe" />
                <input className="input" placeholder="Mot de passe initial (10+ car., lettres et chiffres)" type="text" autoComplete="off" required value={nu.password} onChange={(e) => setNu({ ...nu, password: e.target.value })} aria-label="Mot de passe initial" />
                <button className="btn-primary" type="submit">
                  Créer
                </button>
                {nu.role === "EXTERNAL" && (
                  <select className="input col-span-2" value={nu.clientId} onChange={(e) => setNu({ ...nu, clientId: e.target.value })} aria-label="Client">
                    <option value="">Client rattaché…</option>
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                )}
              </form>
              <div className="mt-3 grid grid-cols-2 gap-3 text-[12px]">
                <div className="rounded-md bg-surface-2 p-2.5">
                  <div className="font-semibold mb-1">Utilisateur</div>
                  <ul className="list-disc pl-4 text-fg-2 space-y-0.5">
                    <li>Voit tous les projets et y travaille : tâches, planning, Mind Map, achats, Kanban</li>
                    <li>Crée ses projets et en gère les paramètres et le budget</li>
                    <li>Ne gère ni les comptes, ni le pool de ressources, ni les calendriers</li>
                  </ul>
                </div>
                <div className="rounded-md bg-surface-2 p-2.5">
                  <div className="font-semibold mb-1">Administrateur</div>
                  <ul className="list-disc pl-4 text-fg-2 space-y-0.5">
                    <li>Tous les droits sur tous les projets, y compris budget, membres et archivage</li>
                    <li>Crée et désactive les comptes, réinitialise les mots de passe</li>
                    <li>Gère le pool de ressources, les calendriers et le journal d&apos;audit</li>
                  </ul>
                </div>
              </div>
            </section>
            <table className="w-full panel text-[12.5px] border-separate border-spacing-0 overflow-hidden">
              <thead>
                <tr className="text-left text-[11px] text-muted">
                  {["Nom", "E-mail", "Groupe", "Ressource", "Dernière connexion", "Actif", ""].map((h, i) => (
                    <th key={i} className="font-semibold px-3 h-8 border-b border-line">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id} className={cn(!u.active && "opacity-50")}>
                    <td className="px-3 h-10 border-b border-line/70 font-medium">
                      {u.name}
                      {u.id === me && <span className="ml-1.5 text-[10.5px] text-muted">(vous)</span>}
                    </td>
                    <td className="px-3 border-b border-line/70 text-fg-2">
                      {u.email}
                      {u.clientId && <span className="block text-[11px] text-muted">{clients.find((c) => c.id === u.clientId)?.name}</span>}
                    </td>
                    <td className="px-3 border-b border-line/70">
                      <RoleSelect
                        value={u.role}
                        advanced={expert || !GROUPS[u.role]}
                        disabled={u.id === me}
                        label={`Groupe de ${u.name}`}
                        small
                        onChange={async (role) => (await call("/api/admin/users", "PATCH", { id: u.id, role })) && router.refresh()}
                      />
                    </td>
                    <td className="px-3 border-b border-line/70">
                      {u.resourceId ? (
                        <span className="text-success text-[12px]" title="Peut être affecté aux tâches ; les retrouve dans « Mes tâches »">
                          Liée
                        </span>
                      ) : u.role === "EXTERNAL" ? (
                        <span className="text-muted">—</span>
                      ) : (
                        <button
                          className="btn-ghost h-6 text-[12px]"
                          title="Créer la ressource de ce compte (ou lier une ressource existante du même nom)"
                          onClick={async () => {
                            const r = await fetch("/api/admin/users", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: u.id, ensureResource: true }) });
                            if (!r.ok) return toast.error("Création impossible");
                            const d = (await r.json()) as { resource: { action: string } };
                            toast.success(d.resource.action === "linked" ? `Ressource existante « ${u.name} » liée au compte` : `Ressource créée pour ${u.name}`);
                            router.refresh();
                          }}
                        >
                          <Plus className="size-3.5" /> Créer
                        </button>
                      )}
                    </td>
                    <td className="px-3 border-b border-line/70 text-fg-2 tabular">{u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString("fr-BE") : "jamais"}</td>
                    <td className="px-3 border-b border-line/70">
                      <input type="checkbox" aria-label={`Compte actif : ${u.name}`} checked={u.active} disabled={u.id === me} onChange={async (e) => (await call("/api/admin/users", "PATCH", { id: u.id, active: e.target.checked })) && router.refresh()} />
                    </td>
                    <td className="px-3 border-b border-line/70 text-right">
                      <button className="btn-ghost h-6" onClick={() => setEditing(u)} aria-label={`Modifier le compte de ${u.name}`}>
                        <Pencil className="size-3.5" /> Modifier
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === "backups" && <BackupsTab />}

        {tab === "calendars" && (
          <div className="grid grid-cols-[260px_1fr] gap-4 max-w-[1100px]">
            <div className="panel p-2 space-y-0.5 self-start">
              {calendars.map((c) => (
                <button key={c.id} className={cn("w-full text-left px-2 h-8 rounded text-[12.5px]", calId === c.id ? "bg-brand-soft text-brand" : "hover:bg-surface-2")} onClick={() => setCalId(c.id)}>
                  {c.name} {c.isDefault && <span className="text-[10.5px] text-muted">(défaut)</span>}
                </button>
              ))}
              <form
                className="flex gap-1 pt-1"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (calName.trim() && (await call("/api/calendars", "POST", { action: "createCalendar", name: calName.trim(), baseId: calendars.find((c) => c.isDefault)?.id ?? null }))) {
                    setCalName("");
                    router.refresh();
                  }
                }}
              >
                <input className="input h-7 flex-1 min-w-0" placeholder="Nouveau calendrier…" value={calName} onChange={(e) => setCalName(e.target.value)} aria-label="Nom du nouveau calendrier" />
                <button className="btn-icon" type="submit" aria-label="Créer le calendrier" disabled={!calName.trim()}>
                  <Plus className="size-3.5" />
                </button>
              </form>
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

/** Mot de passe conforme à la politique (10+ caractères, lettres et chiffres), sans caractères ambigus. */
function generatePassword() {
  const letters = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ";
  const digits = "23456789";
  const all = letters + digits;
  const rnd = (n: number) => {
    const a = new Uint32Array(1);
    crypto.getRandomValues(a);
    return a[0]! % n;
  };
  const chars = Array.from({ length: 12 }, (_, i) => (i === 0 ? letters : i === 1 ? digits : all)).map((set) => set[rnd(set.length)]!);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = rnd(i + 1);
    [chars[i], chars[j]] = [chars[j]!, chars[i]!];
  }
  return chars.join("");
}

/** Modification d'un compte par un administrateur : nom, e-mail et (facultatif) nouveau mot de passe. */
function EditUserDialog({ user, isMe, onClose, onSaved }: { user: U; isMe: boolean; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ name: user.name, email: user.email, password: "" });
  const [show, setShow] = useState(true);
  const [busy, setBusy] = useState(false);
  const changed = f.name.trim() !== user.name || f.email.trim().toLowerCase() !== user.email || f.password.length > 0;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!changed) return onClose();
    const body: Record<string, string> = { id: user.id };
    if (f.name.trim() !== user.name) body.name = f.name.trim();
    if (f.email.trim().toLowerCase() !== user.email) body.email = f.email.trim();
    if (f.password) body.password = f.password;
    setBusy(true);
    const ok = await call("/api/admin/users", "PATCH", body);
    setBusy(false);
    if (!ok) return;
    const parts = [body.email && "e-mail", body.password && "mot de passe", body.name && "nom"].filter(Boolean).join(", ");
    toast.success(
      body.password || body.email
        ? `Compte de ${f.name.trim()} modifié (${parts}).${isMe ? "" : " Ses sessions ouvertes ont été fermées : communiquez-lui ses nouveaux identifiants."}`
        : `Compte de ${f.name.trim()} modifié.`,
    );
    onSaved();
  };

  return (
    <Dialog.Root open onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-black/25 z-50" />
        <Dialog.Content className="fixed left-1/2 top-[14%] -translate-x-1/2 w-[440px] max-w-[94vw] z-50 panel shadow-[var(--shadow-pop)] p-5 animate-in">
          <div className="flex items-start justify-between mb-3">
            <div>
              <Dialog.Title className="font-semibold text-[15px]">Modifier le compte</Dialog.Title>
              <Dialog.Description className="text-[12.5px] text-muted mt-0.5">
                {user.name} · {user.email}
              </Dialog.Description>
            </div>
            <Dialog.Close className="btn-icon" aria-label="Fermer">
              <X className="size-4" />
            </Dialog.Close>
          </div>
          <form className="space-y-3" onSubmit={submit}>
            <label className="block">
              <span className="label">Nom</span>
              <input className="input w-full" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} aria-label="Nom" />
            </label>
            <label className="block">
              <span className="label">E-mail (identifiant de connexion)</span>
              <input className="input w-full" type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} aria-label="E-mail" />
            </label>
            <label className="block">
              <span className="label flex items-center gap-1.5">
                <KeyRound className="size-3.5" /> Nouveau mot de passe <span className="text-muted font-normal">(laisser vide pour ne pas le changer)</span>
              </span>
              <span className="flex gap-1.5">
                <input
                  className="input flex-1 font-mono"
                  type={show ? "text" : "password"}
                  autoComplete="new-password"
                  value={f.password}
                  onChange={(e) => setF({ ...f, password: e.target.value })}
                  aria-label="Nouveau mot de passe"
                  placeholder="10 caractères min., lettres et chiffres"
                />
                <button type="button" className="btn-icon" onClick={() => setShow((v) => !v)} aria-label={show ? "Masquer" : "Afficher"} title={show ? "Masquer" : "Afficher"}>
                  {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
                <button
                  type="button"
                  className="btn-outline h-8"
                  onClick={() => {
                    setF({ ...f, password: generatePassword() });
                    setShow(true);
                  }}
                  title="Générer un mot de passe conforme"
                >
                  <RefreshCw className="size-3.5" /> Générer
                </button>
              </span>
              {isMe && <span className="text-[11px] text-muted">Pour votre propre compte, vous pouvez aussi passer par « Mon compte ».</span>}
            </label>
            {!isMe && (f.password || f.email.trim().toLowerCase() !== user.email) && (
              <p className="text-[11.5px] text-warning leading-snug">L&apos;utilisateur sera déconnecté de toutes ses sessions et devra se reconnecter avec ses nouveaux identifiants.</p>
            )}
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" className="btn-ghost" onClick={onClose}>
                Annuler
              </button>
              <button type="submit" className="btn-primary" disabled={busy || !changed}>
                Enregistrer
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

interface BackupInfo {
  enabled: boolean;
  dir: string;
  status: { lastRunAt: string | null; lastOk: boolean | null; lastError: string | null; lastTrigger: string | null };
  files: { name: string; kind: "database" | "uploads"; size: number; createdAt: string }[];
}
const fmtSize = (n: number) => (n >= 1 << 20 ? `${(n / (1 << 20)).toFixed(1).replace(".", ",")} Mo` : `${Math.max(1, Math.round(n / 1024))} Ko`);
const fmtWhen = (iso: string) => new Date(iso).toLocaleString("fr-BE", { dateStyle: "short", timeStyle: "short" });

/** Sauvegardes automatiques : état, sauvegarde immédiate, téléchargement, procédure de restauration. */
function BackupsTab() {
  const [info, setInfo] = useState<BackupInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const r = await fetch("/api/admin/backups");
    if (r.ok) setInfo((await r.json()) as BackupInfo);
  }, []);
  useEffect(() => void load(), [load]);

  const runNow = async () => {
    setBusy(true);
    const r = await fetch("/api/admin/backups", { method: "POST" });
    setBusy(false);
    if (!r.ok) toast.error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? "Échec de la sauvegarde");
    else toast.success("Sauvegarde effectuée");
    void load();
  };

  if (!info) return <p className="text-muted">Chargement…</p>;
  const last = info.files.find((f) => f.kind === "database");
  const ageH = last ? (Date.now() - Date.parse(last.createdAt)) / 3600_000 : null;
  const tone = info.status.lastOk === false ? "danger" : ageH === null || ageH > 36 ? "warning" : "success";

  return (
    <div className="space-y-4 max-w-[1100px]">
      <section className="panel p-3 flex items-start gap-4">
        <div className="flex-1 space-y-1">
          <h2 className="font-semibold flex items-center gap-2">
            <DatabaseBackup className="size-4" /> Sauvegardes automatiques
          </h2>
          <p className={cn("text-[13px]", tone === "danger" && "text-danger", tone === "warning" && "text-warning", tone === "success" && "text-success")}>
            {info.status.lastOk === false
              ? `Dernière tentative en échec (${info.status.lastRunAt ? fmtWhen(info.status.lastRunAt) : "?"}) : ${info.status.lastError}`
              : last
                ? `Dernière sauvegarde : ${fmtWhen(last.createdAt)}${ageH !== null && ageH > 36 ? " — plus de 36 h, vérifiez le serveur" : ""}`
                : "Aucune sauvegarde pour l'instant."}
          </p>
          <p className="text-[12px] text-muted leading-snug">
            {info.enabled ? "Activées : une sauvegarde par jour vers 2 h (Bruxelles), les 14 dernières sont conservées." : "Désactivées (BACKUP_ENABLED=false) : seules les sauvegardes manuelles sont faites."} Dossier sur le serveur :{" "}
            <code className="font-mono">{info.dir}</code>
          </p>
        </div>
        <button className="btn-primary" onClick={() => void runNow()} disabled={busy}>
          {busy ? <Loader2 className="size-3.5 animate-spin" /> : <DatabaseBackup className="size-3.5" />} Sauvegarder maintenant
        </button>
      </section>

      <table className="w-full panel text-[12.5px] border-separate border-spacing-0 overflow-hidden">
        <thead>
          <tr className="text-left text-[11px] text-muted">
            {["Date", "Contenu", "Taille", ""].map((h, i) => (
              <th key={i} className="font-semibold px-3 h-8 border-b border-line">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {info.files.map((f) => (
            <tr key={f.name}>
              <td className="px-3 h-9 border-b border-line/70 tabular">{fmtWhen(f.createdAt)}</td>
              <td className="px-3 border-b border-line/70">{f.kind === "database" ? "Base de données" : "Pièces jointes"}</td>
              <td className="px-3 border-b border-line/70 tabular text-fg-2">{fmtSize(f.size)}</td>
              <td className="px-3 border-b border-line/70 text-right">
                <a className="btn-ghost h-6" href={`/api/admin/backups?file=${encodeURIComponent(f.name)}`} download>
                  <Download className="size-3.5" /> Télécharger
                </a>
              </td>
            </tr>
          ))}
          {!info.files.length && (
            <tr>
              <td colSpan={4} className="px-3 h-10 text-muted">
                Aucun fichier.
              </td>
            </tr>
          )}
        </tbody>
      </table>

      <section className="panel p-3 text-[12.5px] space-y-1.5 leading-snug">
        <h3 className="font-semibold">Bonnes pratiques</h3>
        <p>Les sauvegardes sont sur le même serveur que l&apos;application : téléchargez régulièrement la dernière, ou activez en plus les sauvegardes S3 de la base dans Coolify, pour en garder une copie ailleurs.</p>
        <p>
          Restauration (sur le serveur, depuis le conteneur de l&apos;application) :{" "}
          <code className="font-mono">pg_restore --clean --if-exists --no-owner -d &quot;$DATABASE_URL&quot; /data/backups/dasoflow-AAAAMMJJ-HHMMSS.dump</code>
        </p>
      </section>
    </div>
  );
}
