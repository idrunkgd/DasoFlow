import Link from "next/link";
import { ProgressBar, STATUS_LABEL } from "@/components/projects/projects-browser";
import { requireUser } from "@/server/auth";
import { listProjects } from "@/server/queries";
import { formatMoney, formatWall } from "@/lib/utils";

export const metadata = { title: "Portefeuille" };

const DAY = 86_400_000;
const toDay = (w: string | null) => (w ? Date.UTC(+w.slice(0, 4), +w.slice(5, 7) - 1, +w.slice(8, 10)) / DAY : null);

export default async function PortfolioPage() {
  const user = await requireUser();
  const projects = (await listProjects(user)).filter((p) => p.status !== "CANCELLED");
  const days = projects.flatMap((p) => [toDay(p.startDate), toDay(p.finishDate)]).filter((d): d is number => d !== null);
  const lo = days.length ? Math.min(...days) : Date.now() / DAY;
  const hi = days.length ? Math.max(...days) : lo + 180;
  const first = new Date(lo * DAY);
  const months: { label: string; x: number; w: number }[] = [];
  for (let y = first.getUTCFullYear(), m = first.getUTCMonth(); Date.UTC(y, m, 1) / DAY <= hi; m === 11 ? ((m = 0), y++) : m++) {
    const a = Math.max(lo, Date.UTC(y, m, 1) / DAY);
    const b = Math.min(hi + 1, Date.UTC(y, m + 1, 1) / DAY);
    months.push({ label: new Date(Date.UTC(y, m, 1)).toLocaleDateString("fr-BE", { month: "short", year: "2-digit", timeZone: "UTC" }), x: (a - lo) / (hi - lo + 1), w: (b - a) / (hi - lo + 1) });
  }
  const today = (Math.floor(Date.now() / DAY) - lo) / (hi - lo + 1);
  const atRisk = projects.filter((p) => p.lateCount > 0).length;
  const budget = projects.reduce((s, p) => s + (p.budget ?? 0), 0);
  const avg = projects.length ? Math.round(projects.reduce((s, p) => s + p.progress, 0) / projects.length) : 0;

  return (
    <div className="flex-1 overflow-auto scroll-thin">
      <div className="p-4 space-y-4">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {[
            ["Projets suivis", projects.length],
            ["Avancement moyen", `${avg} %`],
            ["Projets avec retards", atRisk],
            ["Budget total", formatMoney(budget)],
          ].map(([l, v]) => (
            <div key={l as string} className="panel p-3">
              <div className="text-[11.5px] text-muted">{l}</div>
              <div className="text-[22px] font-semibold tabular">{v}</div>
            </div>
          ))}
        </div>
        <section className="panel overflow-hidden">
          <div className="grid grid-cols-[360px_1fr] border-b border-line bg-surface text-[11px] text-muted font-semibold">
            <div className="px-3 h-8 flex items-center">Projet</div>
            <div className="relative h-8">
              {months.map((m) => (
                <div key={m.label + m.x} className="absolute top-0 h-full border-l border-line px-1 flex items-center whitespace-nowrap overflow-hidden" style={{ left: `${m.x * 100}%`, width: `${m.w * 100}%` }}>
                  {m.label}
                </div>
              ))}
            </div>
          </div>
          {projects.map((p) => {
            const s = toDay(p.startDate);
            const f = toDay(p.finishDate);
            return (
              <Link key={p.id} href={`/projects/${p.id}/overview`} className="grid grid-cols-[360px_1fr] border-b border-line/70 hover:bg-surface-2">
                <div className="px-3 py-2 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[11px] text-muted">{p.code}</span>
                    <span className="font-medium truncate">{p.name}</span>
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-muted mt-0.5">
                    <span>{p.clientName ?? "—"}</span>·<span>{STATUS_LABEL[p.status]}</span>·<span className="tabular">{formatWall(p.finishDate)}</span>
                    <ProgressBar value={p.progress} className="w-16 ml-auto" />
                    <span className="tabular w-8 text-right">{p.progress} %</span>
                  </div>
                </div>
                <div className="relative">
                  {today >= 0 && today <= 1 && <div className="absolute top-0 bottom-0 w-px bg-[var(--today)]" style={{ left: `${today * 100}%` }} />}
                  {s !== null && f !== null && (
                    <div className="absolute top-1/2 -translate-y-1/2 h-3 rounded" style={{ left: `${((s - lo) / (hi - lo + 1)) * 100}%`, width: `${Math.max(0.4, ((f - s + 1) / (hi - lo + 1)) * 100)}%`, background: p.color, opacity: 0.85 }}>
                      <div className="h-full rounded-l bg-black/25" style={{ width: `${p.progress}%` }} />
                    </div>
                  )}
                </div>
              </Link>
            );
          })}
          {projects.length === 0 && <p className="text-center text-muted py-12">Aucun projet.</p>}
        </section>
      </div>
    </div>
  );
}
