"use client";

import { Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { useProject } from "@/lib/client/store";
import { cn } from "@/lib/utils";

interface Risk {
  id: string;
  code: string;
  title: string;
  description: string;
  probability: number;
  impact: number;
  ownerId: string | null;
  ownerName: string | null;
  mitigation: string;
  reviewDate: string | null;
  status: "OPEN" | "MONITORING" | "MITIGATED" | "CLOSED";
  taskIds: string[];
}

const STATUS: Record<Risk["status"], string> = { OPEN: "Ouvert", MONITORING: "Sous surveillance", MITIGATED: "Atténué", CLOSED: "Clos" };
const level = (s: number) => (s >= 15 ? { label: "Critique", color: "#E5484D" } : s >= 8 ? { label: "Élevé", color: "#F59E0B" } : s >= 4 ? { label: "Modéré", color: "#EAB308" } : { label: "Faible", color: "#10B981" });

export function Risks() {
  const snap = useProject((s) => s.snap)!;
  const canPlan = useProject((s) => s.caps.includes("plan"));
  const [risks, setRisks] = useState<Risk[]>([]);
  const [edit, setEdit] = useState<Partial<Risk> | null>(null);
  const [cell, setCell] = useState<[number, number] | null>(null);

  const load = useCallback(async () => {
    const r = await fetch(`/api/projects/${snap.project.id}/risks`);
    if (r.ok) setRisks(((await r.json()) as { risks: Risk[] }).risks);
  }, [snap.project.id]);
  useEffect(() => void load(), [load]);

  const save = async () => {
    if (!edit) return;
    const res = await fetch(`/api/projects/${snap.project.id}/risks`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...edit, probability: edit.probability ?? 3, impact: edit.impact ?? 3, taskIds: edit.taskIds ?? [], ownerId: edit.ownerId || null, reviewDate: edit.reviewDate || null }),
    });
    if (!res.ok) return toast.error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "Enregistrement impossible");
    setEdit(null);
    void load();
  };
  const remove = async (id: string) => {
    if (!window.confirm("Supprimer ce risque ?")) return;
    await fetch(`/api/projects/${snap.project.id}/risks?riskId=${id}`, { method: "DELETE" });
    void load();
  };

  const shown = cell ? risks.filter((r) => r.probability === cell[0] && r.impact === cell[1]) : risks;
  const nextCode = `R-${String(risks.length + 1).padStart(2, "0")}`;

  return (
    <div className="flex-1 min-h-0 flex">
      <div className="flex-1 min-w-0 flex flex-col">
        <div className="view-toolbar shrink-0 flex items-center gap-2 px-3 border-b border-line bg-surface">
          <h2 className="font-semibold">Registre des risques</h2>
          <span className="text-muted text-[12px]">{shown.length}</span>
          {cell && (
            <button className="btn-ghost" onClick={() => setCell(null)}>
              Filtre P{cell[0]} × I{cell[1]} ✕
            </button>
          )}
          {canPlan && (
            <button className="btn-primary ml-auto" onClick={() => setEdit({ code: nextCode, probability: 3, impact: 3, status: "OPEN", taskIds: [] })}>
              <Plus className="size-3.5" /> Nouveau risque
            </button>
          )}
        </div>
        <div className="flex-1 overflow-auto scroll-thin bg-surface">
          <table className="w-full text-[12.5px] border-separate border-spacing-0">
            <thead className="sticky top-0 bg-surface">
              <tr className="text-left text-[11px] text-muted">
                {["Code", "Risque", "P", "I", "Criticité", "Responsable", "Atténuation", "Revue", "Statut", "Tâches", ""].map((h, i) => (
                  <th key={i} className="font-semibold px-3 h-8 border-b border-line">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const s = r.probability * r.impact;
                const lv = level(s);
                return (
                  <tr key={r.id} className="hover:bg-surface-2 cursor-pointer align-top" onClick={() => canPlan && setEdit(r)}>
                    <td className="px-3 py-2 border-b border-line/70 font-mono text-[11.5px]">{r.code}</td>
                    <td className="px-3 py-2 border-b border-line/70">
                      <div className="font-medium">{r.title}</div>
                      {r.description && <div className="text-muted text-[11.5px] line-clamp-2">{r.description}</div>}
                    </td>
                    <td className="px-3 py-2 border-b border-line/70 tabular">{r.probability}</td>
                    <td className="px-3 py-2 border-b border-line/70 tabular">{r.impact}</td>
                    <td className="px-3 py-2 border-b border-line/70">
                      <span className="chip text-white" style={{ background: lv.color }}>
                        {s} · {lv.label}
                      </span>
                    </td>
                    <td className="px-3 py-2 border-b border-line/70 text-fg-2">{r.ownerName}</td>
                    <td className="px-3 py-2 border-b border-line/70 text-fg-2 max-w-[260px]">
                      <span className="line-clamp-2">{r.mitigation}</span>
                    </td>
                    <td className="px-3 py-2 border-b border-line/70 tabular text-fg-2">{r.reviewDate}</td>
                    <td className="px-3 py-2 border-b border-line/70">{STATUS[r.status]}</td>
                    <td className="px-3 py-2 border-b border-line/70 text-fg-2 text-[11.5px]">
                      {r.taskIds.map((id) => snap.tasks.find((t) => t.id === id)?.wbs).filter(Boolean).join(", ")}
                    </td>
                    <td className="px-2 py-2 border-b border-line/70">
                      {canPlan && (
                        <button
                          className="btn-icon"
                          onClick={(e) => {
                            e.stopPropagation();
                            void remove(r.id);
                          }}
                          aria-label="Supprimer"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {shown.length === 0 && <p className="text-center text-muted py-16">Aucun risque enregistré.</p>}
        </div>
      </div>
      <aside className="w-[340px] shrink-0 border-l border-line bg-surface p-3 overflow-y-auto scroll-thin">
        {edit ? (
          <div className="space-y-2">
            <h3 className="font-semibold">{edit.id ? "Modifier le risque" : "Nouveau risque"}</h3>
            <div className="grid grid-cols-[80px_1fr] gap-2">
              <input className="input font-mono" value={edit.code ?? ""} onChange={(e) => setEdit({ ...edit, code: e.target.value })} />
              <input className="input" placeholder="Intitulé" value={edit.title ?? ""} onChange={(e) => setEdit({ ...edit, title: e.target.value })} />
            </div>
            <textarea className="input h-16 py-1.5" placeholder="Description" value={edit.description ?? ""} onChange={(e) => setEdit({ ...edit, description: e.target.value })} />
            <div className="grid grid-cols-2 gap-2">
              <label>
                <span className="label">Probabilité (1–5)</span>
                <input type="number" min={1} max={5} className="input" value={edit.probability ?? 3} onChange={(e) => setEdit({ ...edit, probability: Number(e.target.value) })} />
              </label>
              <label>
                <span className="label">Impact (1–5)</span>
                <input type="number" min={1} max={5} className="input" value={edit.impact ?? 3} onChange={(e) => setEdit({ ...edit, impact: Number(e.target.value) })} />
              </label>
            </div>
            <label className="block">
              <span className="label">Responsable</span>
              <select className="input" value={edit.ownerId ?? ""} onChange={(e) => setEdit({ ...edit, ownerId: e.target.value || null })}>
                <option value="">—</option>
                {snap.members.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
            <textarea className="input h-16 py-1.5" placeholder="Plan d'atténuation" value={edit.mitigation ?? ""} onChange={(e) => setEdit({ ...edit, mitigation: e.target.value })} />
            <div className="grid grid-cols-2 gap-2">
              <label>
                <span className="label">Date de revue</span>
                <input type="date" className="input" value={edit.reviewDate ?? ""} onChange={(e) => setEdit({ ...edit, reviewDate: e.target.value })} />
              </label>
              <label>
                <span className="label">Statut</span>
                <select className="input" value={edit.status ?? "OPEN"} onChange={(e) => setEdit({ ...edit, status: e.target.value as Risk["status"] })}>
                  {Object.entries(STATUS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="block">
              <span className="label">Tâches associées</span>
              <select
                multiple
                className="input h-28 py-1"
                value={edit.taskIds ?? []}
                onChange={(e) => setEdit({ ...edit, taskIds: Array.from(e.target.selectedOptions).map((o) => o.value) })}
              >
                {snap.tasks.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.wbs} {t.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex justify-end gap-2 pt-1">
              <button className="btn-ghost" onClick={() => setEdit(null)}>
                Annuler
              </button>
              <button className="btn-primary" onClick={() => void save()} disabled={!edit.title || !edit.code}>
                Enregistrer
              </button>
            </div>
          </div>
        ) : (
          <>
            <h3 className="font-semibold mb-2">Matrice probabilité × impact</h3>
            <div className="grid grid-cols-[20px_repeat(5,1fr)] gap-1 text-[11px]">
              {[5, 4, 3, 2, 1].map((p) => (
                <div key={p} className="contents">
                  <div className="grid place-items-center text-muted">{p}</div>
                  {[1, 2, 3, 4, 5].map((i) => {
                    const n = risks.filter((r) => r.probability === p && r.impact === i && r.status !== "CLOSED").length;
                    const lv = level(p * i);
                    return (
                      <button
                        key={i}
                        onClick={() => setCell(cell && cell[0] === p && cell[1] === i ? null : [p, i])}
                        className={cn("aspect-square rounded grid place-items-center font-semibold", cell?.[0] === p && cell[1] === i && "ring-2 ring-[var(--text)]")}
                        style={{ background: `color-mix(in srgb, ${lv.color} ${n ? 70 : 18}%, transparent)`, color: n ? "white" : "transparent" }}
                        title={`Probabilité ${p} × Impact ${i}`}
                      >
                        {n || "·"}
                      </button>
                    );
                  })}
                </div>
              ))}
              <div />
              {[1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="text-center text-muted">
                  {i}
                </div>
              ))}
            </div>
            <p className="text-[11px] text-muted mt-2">Lignes : probabilité · colonnes : impact. Les risques clos ne sont pas comptés.</p>
          </>
        )}
      </aside>
    </div>
  );
}
