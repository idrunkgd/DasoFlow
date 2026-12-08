"use client";

import { Download, FileUp, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useProject } from "@/lib/client/store";

interface Doc {
  id: string;
  name: string;
  size: number;
  taskId: string | null;
  createdAt: string;
  uploadedBy: string | null;
}

const size = (n: number) => (n > 1e6 ? `${(n / 1e6).toFixed(1)} Mo` : `${Math.ceil(n / 1e3)} Ko`);

export function Documents() {
  const snap = useProject((s) => s.snap)!;
  const canTrack = useProject((s) => s.caps.includes("track"));
  const canPlan = useProject((s) => s.caps.includes("plan"));
  const [docs, setDocs] = useState<Doc[]>([]);
  const [taskId, setTaskId] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const r = await fetch(`/api/projects/${snap.project.id}/attachments`);
    if (r.ok) setDocs(((await r.json()) as { attachments: Doc[] }).attachments);
  }, [snap.project.id]);
  useEffect(() => void load(), [load]);

  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    for (const f of Array.from(files)) {
      const fd = new FormData();
      fd.append("file", f);
      if (taskId) fd.append("taskId", taskId);
      const r = await fetch(`/api/projects/${snap.project.id}/attachments`, { method: "POST", body: fd });
      if (!r.ok) toast.error(`${f.name} : ${((await r.json().catch(() => ({}))) as { error?: string }).error ?? "échec"}`);
    }
    setBusy(false);
    void load();
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="view-toolbar shrink-0 flex items-center gap-2 px-3 border-b border-line bg-surface">
        <h2 className="font-semibold">Documents</h2>
        <span className="text-muted text-[12px]">{docs.length}</span>
        {canTrack && (
          <>
            <select className="input h-7 w-[260px] ml-auto" value={taskId} onChange={(e) => setTaskId(e.target.value)}>
              <option value="">Rattacher au projet</option>
              {snap.tasks.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.wbs} {t.name}
                </option>
              ))}
            </select>
            <input ref={input} type="file" multiple className="hidden" onChange={(e) => void upload(e.target.files)} />
            <button className="btn-primary" disabled={busy} onClick={() => input.current?.click()}>
              <FileUp className="size-3.5" /> Ajouter
            </button>
          </>
        )}
      </div>
      <div
        className="flex-1 overflow-auto scroll-thin bg-surface"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          if (canTrack) void upload(e.dataTransfer.files);
        }}
      >
        <table className="w-full text-[12.5px] border-separate border-spacing-0">
          <thead className="sticky top-0 bg-surface">
            <tr className="text-left text-[11px] text-muted">
              {["Nom", "Tâche", "Taille", "Ajouté par", "Date", ""].map((h, i) => (
                <th key={i} className="font-semibold px-3 h-8 border-b border-line">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {docs.map((d) => {
              const t = snap.tasks.find((x) => x.id === d.taskId);
              return (
                <tr key={d.id} className="hover:bg-surface-2">
                  <td className="px-3 h-9 border-b border-line/70 font-medium">{d.name}</td>
                  <td className="px-3 border-b border-line/70 text-fg-2">{t ? `${t.wbs} ${t.name}` : "—"}</td>
                  <td className="px-3 border-b border-line/70 tabular text-fg-2">{size(d.size)}</td>
                  <td className="px-3 border-b border-line/70 text-fg-2">{d.uploadedBy}</td>
                  <td className="px-3 border-b border-line/70 tabular text-fg-2">{new Date(d.createdAt).toLocaleDateString("fr-BE")}</td>
                  <td className="px-2 border-b border-line/70 whitespace-nowrap">
                    <a className="btn-icon" href={`/api/projects/${snap.project.id}/attachments?download=${d.id}`} aria-label="Télécharger">
                      <Download className="size-3.5" />
                    </a>
                    {canPlan && (
                      <button
                        className="btn-icon"
                        aria-label="Supprimer"
                        onClick={async () => {
                          if (!window.confirm(`Supprimer « ${d.name} » ?`)) return;
                          await fetch(`/api/projects/${snap.project.id}/attachments?fileId=${d.id}`, { method: "DELETE" });
                          void load();
                        }}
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
        {docs.length === 0 && <p className="text-center text-muted py-16">Aucun document. Glissez-déposez des fichiers ici.</p>}
      </div>
    </div>
  );
}
