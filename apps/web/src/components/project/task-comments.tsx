"use client";

import { MessageSquare, Pencil, Send, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useProject } from "@/lib/client/store";
import { cn, initialsOf } from "@/lib/utils";

interface Comment {
  id: string;
  body: string;
  mentions: string[];
  createdAt: string;
  editedAt: string | null;
  authorId: string;
  authorName: string;
}
interface Person {
  id: string;
  name: string;
  email: string;
}

let peopleCache: Promise<Person[]> | null = null;
const loadPeople = () =>
  (peopleCache ??= fetch("/api/users")
    .then((r) => (r.ok ? r.json() : { users: [] }))
    .then((d: { users: Person[] }) => d.users)
    .catch(() => []));

let meCache: Promise<{ id: string; role: string } | null> | null = null;
const loadMe = () =>
  (meCache ??= fetch("/api/me")
    .then((r) => (r.ok ? r.json() : null))
    .then((d: { user?: { id: string; role: string } } | null) => d?.user ?? null)
    .catch(() => null));

function ago(iso: string) {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (s < 60) return "à l'instant";
  if (s < 3600) return `il y a ${Math.floor(s / 60)} min`;
  if (s < 86400) return `il y a ${Math.floor(s / 3600)} h`;
  if (s < 7 * 86400) return `il y a ${Math.floor(s / 86400)} j`;
  return new Date(iso).toLocaleDateString("fr-BE", { day: "2-digit", month: "2-digit", year: "2-digit" });
}

/** Texte d'un commentaire avec les @mentions mises en évidence. */
function Body({ text, names }: { text: string; names: string[] }) {
  if (!names.length) return <>{text}</>;
  const re = new RegExp(`(@(?:${names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")}))`, "g");
  return (
    <>
      {text.split(re).map((part, i) =>
        part.startsWith("@") && names.includes(part.slice(1)) ? (
          <span key={i} className="rounded bg-brand-soft text-brand font-medium px-0.5">
            {part}
          </span>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </>
  );
}

/** Fil de commentaires d'une tâche : @mention avec suggestions, modification et suppression de ses messages. */
export function TaskComments({ taskId }: { taskId: string }) {
  const projectId = useProject((s) => s.snap!.project.id);
  const canTrack = useProject((s) => s.caps.includes("track"));
  const [comments, setComments] = useState<Comment[] | null>(null);
  const [people, setPeople] = useState<Person[]>([]);
  const [me, setMe] = useState<{ id: string; role: string } | null>(null);
  const [text, setText] = useState("");
  const [mentions, setMentions] = useState<Map<string, string>>(new Map());
  const [suggest, setSuggest] = useState<{ q: string; at: number; idx: number } | null>(null);
  const [sending, setSending] = useState(false);
  const [editing, setEditing] = useState<{ id: string; body: string } | null>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    const r = await fetch(`/api/projects/${projectId}/comments?taskId=${taskId}`);
    if (r.ok) setComments(((await r.json()) as { comments: Comment[] }).comments);
  }, [projectId, taskId]);

  useEffect(() => {
    setComments(null);
    setText("");
    setMentions(new Map());
    void load();
    const t = setInterval(() => document.visibilityState === "visible" && void load(), 20_000);
    return () => clearInterval(t);
  }, [load]);
  useEffect(() => {
    void loadPeople().then(setPeople);
    void loadMe().then(setMe);
  }, []);

  const matches = useMemo(() => {
    if (!suggest) return [];
    const q = suggest.q.toLowerCase();
    return people.filter((p) => p.name.toLowerCase().includes(q) || p.email.toLowerCase().startsWith(q)).slice(0, 6);
  }, [suggest, people]);
  const allNames = useMemo(() => people.map((p) => p.name).sort((a, b) => b.length - a.length), [people]);

  const onChange = (v: string, caret: number) => {
    setText(v);
    // « @ » en début de mot, suivi de lettres (espaces autorisés pour les prénoms + noms, max 30 caractères)
    const before = v.slice(0, caret);
    const m = /(^|\s)@([^\s@][^@\n]{0,29})?$/.exec(before);
    if (m) setSuggest({ q: (m[2] ?? "").trimStart(), at: before.length - (m[2]?.length ?? 0) - 1, idx: 0 });
    else setSuggest(null);
  };
  const pick = (p: Person) => {
    if (!suggest) return;
    const caret = taRef.current?.selectionStart ?? text.length;
    const next = `${text.slice(0, suggest.at)}@${p.name} ${text.slice(caret)}`;
    setText(next);
    setMentions((m) => new Map(m).set(p.id, p.name));
    setSuggest(null);
    requestAnimationFrame(() => {
      const pos = suggest.at + p.name.length + 2;
      taRef.current?.focus();
      taRef.current?.setSelectionRange(pos, pos);
    });
  };

  const send = async () => {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    const ids = [...mentions].filter(([, name]) => body.includes(`@${name}`)).map(([id]) => id);
    const r = await fetch(`/api/projects/${projectId}/comments`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ taskId, body, mentions: ids }) });
    setSending(false);
    if (!r.ok) return toast.error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? "Envoi impossible");
    const d = (await r.json()) as { mentions: string[] };
    if (d.mentions.length) toast.success(`${d.mentions.length} personne${d.mentions.length > 1 ? "s" : ""} notifiée${d.mentions.length > 1 ? "s" : ""}`);
    setText("");
    setMentions(new Map());
    await load();
    requestAnimationFrame(() => endRef.current?.scrollIntoView({ block: "nearest" }));
  };

  const saveEdit = async () => {
    if (!editing) return;
    const r = await fetch(`/api/projects/${projectId}/comments`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ commentId: editing.id, body: editing.body }) });
    if (!r.ok) return toast.error("Modification impossible");
    setEditing(null);
    void load();
  };
  const remove = async (c: Comment) => {
    if (!window.confirm("Supprimer ce commentaire ?")) return;
    const r = await fetch(`/api/projects/${projectId}/comments?commentId=${c.id}`, { method: "DELETE" });
    if (!r.ok) return toast.error("Suppression impossible");
    void load();
  };

  return (
    <section className="space-y-2" aria-label="Commentaires">
      <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted flex items-center gap-1.5">
        <MessageSquare className="size-3.5" /> Commentaires
        {comments && comments.length > 0 && <span className="normal-case tracking-normal font-medium text-fg-2 tabular">{comments.length}</span>}
      </h3>
      {comments === null ? (
        <p className="text-[12px] text-muted">Chargement…</p>
      ) : comments.length === 0 ? (
        <p className="text-[12px] text-muted">Aucun commentaire. Tapez @ pour mentionner un collègue : il sera prévenu.</p>
      ) : (
        <ul className="space-y-2.5">
          {comments.map((c) => {
            const mine = me?.id === c.authorId;
            return (
              <li key={c.id} className="group flex gap-2" data-comment>
                <span className="size-6 rounded-full bg-surface-3 grid place-items-center text-[9.5px] font-semibold text-fg-2 shrink-0 mt-0.5">{initialsOf(c.authorName)}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline gap-1.5 text-[11.5px]">
                    <span className="font-semibold text-fg">{c.authorName}</span>
                    <span className="text-muted" title={new Date(c.createdAt).toLocaleString("fr-BE")}>
                      {ago(c.createdAt)}
                      {c.editedAt && " · modifié"}
                    </span>
                    {(mine || me?.role === "ADMIN") && editing?.id !== c.id && (
                      <span className="ml-auto flex gap-0.5 opacity-0 group-hover:opacity-100">
                        {mine && (
                          <button className="btn-icon size-5" onClick={() => setEditing({ id: c.id, body: c.body })} aria-label="Modifier le commentaire" title="Modifier">
                            <Pencil className="size-3" />
                          </button>
                        )}
                        <button className="btn-icon size-5 hover:text-danger" onClick={() => void remove(c)} aria-label="Supprimer le commentaire" title="Supprimer">
                          <Trash2 className="size-3" />
                        </button>
                      </span>
                    )}
                  </div>
                  {editing?.id === c.id ? (
                    <div className="mt-1 space-y-1">
                      <textarea
                        className="input w-full py-1.5 text-[12.5px] leading-snug resize-y"
                        rows={3}
                        value={editing.body}
                        onChange={(e) => setEditing({ id: c.id, body: e.target.value })}
                        onKeyDown={(e) => {
                          e.stopPropagation();
                          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void saveEdit();
                          if (e.key === "Escape") setEditing(null);
                        }}
                        autoFocus
                      />
                      <div className="flex justify-end gap-1">
                        <button className="btn-ghost h-6 text-[12px]" onClick={() => setEditing(null)}>
                          Annuler
                        </button>
                        <button className="btn-primary h-6 text-[12px]" onClick={() => void saveEdit()} disabled={!editing.body.trim()}>
                          Enregistrer
                        </button>
                      </div>
                    </div>
                  ) : (
                    <p className="text-[12.5px] leading-snug whitespace-pre-wrap break-words mt-0.5">
                      <Body text={c.body} names={allNames} />
                    </p>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <div ref={endRef} />
      {canTrack && (
        <div className="relative">
          <textarea
            ref={taRef}
            className="input w-full py-1.5 pr-9 text-[12.5px] leading-snug resize-none"
            rows={text.includes("\n") || text.length > 60 ? 3 : 2}
            placeholder="Écrire un commentaire… (@ pour mentionner, Ctrl+Entrée pour envoyer)"
            value={text}
            onChange={(e) => onChange(e.target.value, e.target.selectionStart)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (suggest && matches.length) {
                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault();
                  setSuggest({ ...suggest, idx: (suggest.idx + (e.key === "ArrowDown" ? 1 : matches.length - 1)) % matches.length });
                  return;
                }
                if (e.key === "Enter" || e.key === "Tab") {
                  e.preventDefault();
                  pick(matches[suggest.idx]!);
                  return;
                }
                if (e.key === "Escape") {
                  e.preventDefault();
                  setSuggest(null);
                  return;
                }
              }
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                void send();
              }
            }}
            onBlur={() => setTimeout(() => setSuggest(null), 150)}
            aria-label="Nouveau commentaire"
          />
          <button className="btn-icon absolute right-1.5 bottom-2 text-brand disabled:text-muted" onClick={() => void send()} disabled={!text.trim() || sending} aria-label="Envoyer le commentaire" title="Envoyer (Ctrl+Entrée)">
            <Send className="size-4" />
          </button>
          {suggest && matches.length > 0 && (
            <ul role="listbox" aria-label="Personnes à mentionner" className="absolute left-0 right-0 bottom-full mb-1 z-20 panel shadow-[var(--shadow-pop)] p-1 text-[12.5px]">
              {matches.map((p, i) => (
                <li
                  key={p.id}
                  role="option"
                  aria-selected={i === suggest.idx}
                  className={cn("flex items-center gap-2 px-2 py-1 rounded cursor-pointer", i === suggest.idx ? "bg-brand-soft text-brand" : "hover:bg-surface-2")}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    pick(p);
                  }}
                >
                  <span className="size-5 rounded-full bg-surface-3 grid place-items-center text-[8.5px] font-semibold text-fg-2">{initialsOf(p.name)}</span>
                  <span className="font-medium">{p.name}</span>
                  <span className="text-muted text-[11px] truncate">{p.email}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
