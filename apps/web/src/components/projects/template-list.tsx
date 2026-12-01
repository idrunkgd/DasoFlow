"use client";

import { LayoutTemplate } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

export function TemplateList({ templates, canUse }: { templates: { id: string; code: string; name: string; taskCount: number }[]; canUse: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const use = async (id: string, name: string) => {
    const code = window.prompt("Code du nouveau projet");
    if (!code) return;
    const pname = window.prompt("Nom du nouveau projet", name.replace(/^Modèle — /, ""));
    if (!pname) return;
    const start = window.prompt("Date de début (AAAA-MM-JJ)", new Date().toISOString().slice(0, 10));
    if (!start || !/^\d{4}-\d{2}-\d{2}$/.test(start)) return toast.error("Date invalide");
    setBusy(id);
    const r = await fetch(`/api/projects/${id}/duplicate`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code, name: pname, startDate: start }) });
    setBusy(null);
    const d = (await r.json().catch(() => ({}))) as { id?: string; error?: string };
    if (!r.ok || !d.id) return toast.error(d.error ?? "Création impossible");
    router.push(`/projects/${d.id}/gantt`);
  };
  return (
    <div className="flex-1 overflow-auto scroll-thin">
      <header className="h-11 border-b border-line bg-surface flex items-center px-4 gap-2">
        <h1 className="font-semibold text-[14px]">Modèles de projets</h1>
        <span className="text-muted text-[12px]">Créez un modèle depuis Paramètres › Cycle de vie d'un projet.</span>
      </header>
      <div className="p-4 grid md:grid-cols-2 xl:grid-cols-3 gap-3">
        {templates.map((t) => (
          <div key={t.id} className="panel p-3 flex items-center gap-3">
            <LayoutTemplate className="size-5 text-brand" />
            <div className="min-w-0 flex-1">
              <Link href={`/projects/${t.id}/mindmap`} className="font-medium truncate block">
                {t.name}
              </Link>
              <div className="text-[11px] text-muted">
                <span className="font-mono">{t.code}</span> · {t.taskCount} tâches
              </div>
            </div>
            {canUse && (
              <button className="btn-outline" disabled={busy === t.id} onClick={() => void use(t.id, t.name)}>
                Utiliser
              </button>
            )}
          </div>
        ))}
        {templates.length === 0 && <p className="text-muted col-span-full text-center py-12">Aucun modèle pour le moment.</p>}
      </div>
    </div>
  );
}
