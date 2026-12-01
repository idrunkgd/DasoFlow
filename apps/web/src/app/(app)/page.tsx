import { AlertTriangle, ArrowRight, CheckSquare, FolderKanban, Star } from "lucide-react";
import Link from "next/link";
import { ProgressBar } from "@/components/projects/projects-browser";
import { requireUser } from "@/server/auth";
import { myTasks } from "@/server/my-tasks";
import { listProjects } from "@/server/queries";
import { formatWall } from "@/lib/utils";

export const metadata = { title: "Accueil" };

export default async function HomePage() {
  const user = await requireUser();
  const [projects, tasks] = await Promise.all([listProjects(user), myTasks(user)]);
  const favs = projects.filter((p) => p.favorite);
  const active = projects.filter((p) => p.status === "ACTIVE").slice(0, 8);
  const now = new Date().toISOString().slice(0, 16);
  const late = tasks.filter((t) => t.finish && t.finish < now);
  const week = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 16);
  const thisWeek = tasks.filter((t) => t.start && t.start <= week && !(t.finish && t.finish < now));
  const hour = new Date().getHours();

  return (
    <div className="flex-1 overflow-auto scroll-thin">
      <div className="max-w-[1280px] mx-auto px-6 py-6 space-y-6">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">
            {hour < 12 ? "Bonjour" : hour < 18 ? "Bon après-midi" : "Bonsoir"}, {user.name.split(" ")[0]}
          </h1>
          <p className="text-muted mt-0.5">
            {projects.length} projet{projects.length > 1 ? "s" : ""} actif{projects.length > 1 ? "s" : ""} · {tasks.length} tâche{tasks.length > 1 ? "s" : ""} en cours ou à venir
            {late.length > 0 && <span className="text-warning"> · {late.length} en retard</span>}
          </p>
        </div>

        <div className="grid lg:grid-cols-3 gap-4">
          <section className="panel lg:col-span-2">
            <div className="h-10 px-3 flex items-center border-b border-line">
              <FolderKanban className="size-4 text-muted mr-2" />
              <h2 className="font-semibold">Projets en cours</h2>
              <Link href="/projects" className="ml-auto text-[12px] text-brand flex items-center gap-1">
                Tous les projets <ArrowRight className="size-3" />
              </Link>
            </div>
            <ul className="divide-y divide-line">
              {(favs.length ? [...favs, ...active.filter((a) => !a.favorite)] : active).slice(0, 8).map((p) => (
                <li key={p.id}>
                  <Link href={`/projects/${p.id}/gantt`} className="flex items-center gap-3 px-3 h-11 hover:bg-surface-2">
                    <span className="size-2 rounded-sm" style={{ background: p.color }} />
                    <span className="font-mono text-[11px] text-muted w-20 truncate">{p.code}</span>
                    <span className="font-medium truncate flex-1">
                      {p.name}
                      {p.favorite && <Star className="inline size-3 ml-1 text-warning fill-warning" />}
                    </span>
                    <span className="text-[11.5px] text-muted hidden md:inline">{p.clientName}</span>
                    <span className="text-[11.5px] tabular text-fg-2 w-20 text-right">{formatWall(p.finishDate)}</span>
                    <ProgressBar value={p.progress} className="w-24" />
                    <span className="tabular text-[11px] text-muted w-9 text-right">{p.progress} %</span>
                    {p.lateCount > 0 && (
                      <span className="chip bg-warning/10 text-warning">
                        <AlertTriangle className="size-3" />
                        {p.lateCount}
                      </span>
                    )}
                  </Link>
                </li>
              ))}
              {projects.length === 0 && <li className="px-3 py-8 text-center text-muted">Aucun projet pour le moment.</li>}
            </ul>
          </section>

          <section className="panel">
            <div className="h-10 px-3 flex items-center border-b border-line">
              <CheckSquare className="size-4 text-muted mr-2" />
              <h2 className="font-semibold">Mes tâches cette semaine</h2>
              <Link href="/my-tasks" className="ml-auto text-[12px] text-brand">
                Tout voir
              </Link>
            </div>
            <ul className="divide-y divide-line">
              {[...late, ...thisWeek.filter((t) => !late.includes(t))].slice(0, 10).map((t) => (
                <li key={t.id}>
                  <Link href={`/projects/${t.projectId}/gantt`} className="block px-3 py-2 hover:bg-surface-2">
                    <div className="flex items-center gap-2">
                      <span className="truncate font-medium flex-1">{t.name}</span>
                      {late.includes(t) && <AlertTriangle className="size-3.5 text-warning" />}
                    </div>
                    <div className="text-[11px] text-muted flex gap-2">
                      <span className="font-mono">{t.projectCode}</span>
                      <span className="tabular">
                        {formatWall(t.start)} → {formatWall(t.finish)}
                      </span>
                      <span className="ml-auto tabular">{Math.round(t.percentComplete)} %</span>
                    </div>
                  </Link>
                </li>
              ))}
              {tasks.length === 0 && (
                <li className="px-3 py-8 text-center text-muted text-[12px]">
                  Aucune tâche affectée. Liez votre compte à une ressource dans Ressources pour voir vos tâches ici.
                </li>
              )}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
