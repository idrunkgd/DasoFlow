import Link from "next/link";
import { requireUser } from "@/server/auth";
import { myTasks } from "@/server/my-tasks";
import { formatWall } from "@/lib/utils";

export const metadata = { title: "Mes tâches" };

export default async function MyTasksPage() {
  const user = await requireUser();
  const tasks = await myTasks(user);
  const now = new Date().toISOString().slice(0, 16);
  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <header className="h-11 shrink-0 border-b border-line bg-surface flex items-center gap-2 px-4">
        <h1 className="font-semibold text-[14px]">Mes tâches</h1>
        <span className="text-muted text-[12px]">{tasks.length} non terminées</span>
      </header>
      <div className="flex-1 overflow-auto scroll-thin">
        <table className="w-full text-[12.5px] border-separate border-spacing-0">
          <thead className="sticky top-0 bg-surface">
            <tr className="text-left text-[11px] text-muted">
              {["Projet", "WBS", "Tâche", "Statut", "Début", "Fin", "Affectation", "Avancement"].map((h) => (
                <th key={h} className="font-semibold px-3 h-8 border-b border-line">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {tasks.map((t) => (
              <tr key={t.id} className="hover:bg-surface-2">
                <td className="px-3 h-9 border-b border-line/70 font-mono text-[11.5px]">{t.projectCode}</td>
                <td className="px-3 border-b border-line/70 font-mono text-[11px] text-fg-2">{t.wbs}</td>
                <td className="px-3 border-b border-line/70 font-medium">
                  <Link href={`/projects/${t.projectId}/gantt?task=${t.id}`}>{t.name}</Link>
                  {t.critical && <span className="chip bg-danger/10 text-danger ml-2">Critique</span>}
                </td>
                <td className="px-3 border-b border-line/70">
                  {t.statusName && (
                    <span className="chip" style={{ background: `color-mix(in srgb, ${t.statusColor} 14%, transparent)`, color: t.statusColor ?? undefined }}>
                      {t.statusName}
                    </span>
                  )}
                </td>
                <td className="px-3 border-b border-line/70 tabular">{formatWall(t.start)}</td>
                <td className={`px-3 border-b border-line/70 tabular ${t.finish && t.finish < now ? "text-warning font-medium" : ""}`}>{formatWall(t.finish)}</td>
                <td className="px-3 border-b border-line/70 tabular text-fg-2">{Math.round(t.units * 100)} %</td>
                <td className="px-3 border-b border-line/70 tabular">{Math.round(t.percentComplete)} %</td>
              </tr>
            ))}
          </tbody>
        </table>
        {tasks.length === 0 && <p className="text-center text-muted py-16">Aucune tâche affectée à votre ressource.</p>}
      </div>
    </div>
  );
}
