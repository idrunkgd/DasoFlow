"use client";

import { ListChecks, Plus, X } from "lucide-react";
import { useMemo, useState } from "react";
import { useProject } from "@/lib/client/store";
import { newId } from "@/lib/ops";
import { cn } from "@/lib/utils";

/** Checklist d'une tâche : petites étapes cochables (points de contrôle, actions), sans planification. */
export function Checklist({ taskId }: { taskId: string }) {
  const all = useProject((s) => s.snap!.checklist);
  const items = useMemo(() => all.filter((c) => c.taskId === taskId).sort((a, b) => a.order - b.order), [all, taskId]);
  const dispatch = useProject((s) => s.dispatch);
  const canTrack = useProject((s) => s.caps.includes("track"));
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const done = items.filter((c) => c.done).length;

  const add = () => {
    const lines = draft
      .split(/\r?\n/)
      .map((l) => l.replace(/^\s*(?:[-*•]|\[\s?[xX ]?\s?\])\s*/, "").trim())
      .filter(Boolean);
    if (!lines.length) return;
    const start = Math.max(0, ...items.map((c) => c.order + 1));
    dispatch(
      lines.map((text, i) => ({ op: "check.create", item: { id: newId(), taskId, text, order: start + i } })),
      { label: "Ajouter à la checklist" },
    );
    setDraft("");
  };

  return (
    <section className="space-y-1.5" aria-label="Checklist">
      <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted flex items-center gap-1.5">
        <ListChecks className="size-3.5" /> Checklist
        {items.length > 0 && (
          <span className={cn("ml-auto normal-case tracking-normal font-medium tabular", done === items.length ? "text-success" : "text-fg-2")}>
            {done} / {items.length}
          </span>
        )}
      </h3>
      {items.length > 0 && (
        <div className="h-1 rounded-full bg-surface-3 overflow-hidden">
          <div className="h-full bg-[var(--success)] transition-[width]" style={{ width: `${(done / items.length) * 100}%` }} />
        </div>
      )}
      <ul className="space-y-0.5">
        {items.map((c) => (
          <li key={c.id} className="group flex items-start gap-2 rounded px-1 py-0.5 hover:bg-surface-2">
            <input
              type="checkbox"
              className="mt-[3px] accent-[var(--success)] shrink-0"
              checked={c.done}
              disabled={!canTrack}
              onChange={(e) => dispatch([{ op: "check.update", id: c.id, patch: { done: e.target.checked } }], { label: e.target.checked ? "Cocher" : "Décocher" })}
              aria-label={c.text}
            />
            {editing?.id === c.id ? (
              <input
                className="input h-6 flex-1 text-[12.5px]"
                autoFocus
                value={editing.text}
                onChange={(e) => setEditing({ id: c.id, text: e.target.value })}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                  if (e.key === "Escape") setEditing(null);
                }}
                onBlur={() => {
                  const text = editing.text.trim();
                  if (text && text !== c.text) dispatch([{ op: "check.update", id: c.id, patch: { text } }], { label: "Modifier l'élément" });
                  setEditing(null);
                }}
                aria-label="Modifier l'élément"
              />
            ) : (
              <span
                className={cn("flex-1 text-[12.5px] leading-snug break-words cursor-text", c.done && "line-through text-muted")}
                onDoubleClick={() => canTrack && setEditing({ id: c.id, text: c.text })}
                title={canTrack ? "Double-clic pour modifier" : undefined}
              >
                {c.text}
              </span>
            )}
            {canTrack && (
              <button
                className="opacity-0 group-hover:opacity-100 focus:opacity-100 text-muted hover:text-danger shrink-0"
                onClick={() => dispatch([{ op: "check.delete", id: c.id }], { label: "Supprimer l'élément" })}
                aria-label={`Supprimer « ${c.text} »`}
                title="Supprimer"
              >
                <X className="size-3.5" />
              </button>
            )}
          </li>
        ))}
      </ul>
      {canTrack && (
        <form
          className="flex gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
        >
          <input
            className="input h-7 flex-1 text-[12.5px]"
            placeholder={items.length ? "Ajouter un élément…" : "Ajouter un élément (ou coller une liste)…"}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onPaste={(e) => {
              const txt = e.clipboardData.getData("text");
              if (txt.includes("\n")) {
                e.preventDefault();
                setDraft(txt);
                setTimeout(() => document.getElementById(`chk-add-${taskId}`)?.click(), 0);
              }
            }}
            onKeyDown={(e) => e.stopPropagation()}
            aria-label="Nouvel élément de checklist"
          />
          <button id={`chk-add-${taskId}`} type="submit" className="btn-outline h-7 px-2" disabled={!draft.trim()} aria-label="Ajouter">
            <Plus className="size-3.5" />
          </button>
        </form>
      )}
    </section>
  );
}
