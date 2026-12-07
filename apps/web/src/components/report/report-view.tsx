"use client";

import { ChevronDown, ChevronRight, FileDown, Loader2, Presentation, RotateCcw } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useProject } from "@/lib/client/store";
import { buildReport, defaultReportOptions, RAG_COLOR, RAG_LABEL, REPORT_SECTIONS, todayIso, type Rag, type ReportOptions, type RiskInput } from "@/lib/report";
import { cn } from "@/lib/utils";
import { exportPdf, exportPptx, reportFileName } from "./report-export";
import { SlideView } from "./slide-view";
import { buildSlides, SLIDE_H, SLIDE_W } from "./slides";

const storageKey = (id: string) => `dasoflow.report.v1.${id}`;

function loadOptions(projectId: string): ReportOptions {
  const def = defaultReportOptions(todayIso());
  try {
    const raw = localStorage.getItem(storageKey(projectId));
    if (!raw) return def;
    const saved = JSON.parse(raw) as Partial<ReportOptions>;
    // La date n'est pas mémorisée : un rapport se fait toujours « à date ».
    return { ...def, ...saved, date: def.date, sections: { ...def.sections, ...saved.sections }, rag: saved.rag ?? {}, comments: saved.comments ?? {} };
  } catch {
    return def;
  }
}

function RagSelect({ value, auto, onChange }: { value: Rag | undefined; auto: Rag; onChange: (v: Rag | undefined) => void }) {
  const cur = value ?? auto;
  return (
    <span className="relative inline-flex items-center shrink-0">
      <span className="pointer-events-none absolute left-2 size-2.5 rounded-full" style={{ background: RAG_COLOR[cur] }} />
      <select
        className="input h-7 pl-6 pr-1 text-[12px] w-[118px]"
        value={value ?? ""}
        onChange={(e) => onChange((e.target.value || undefined) as Rag | undefined)}
        aria-label="Météo"
        title={value ? "Météo imposée" : "Météo calculée automatiquement"}
      >
        <option value="">Auto ({RAG_LABEL[auto]})</option>
        {(["GREEN", "AMBER", "RED"] as Rag[]).map((r) => (
          <option key={r} value={r}>
            {RAG_LABEL[r]}
          </option>
        ))}
      </select>
    </span>
  );
}

/** Générateur de slides de statut : configuration à gauche, aperçu à droite, export PowerPoint ou PDF. */
export function ReportView() {
  const snap = useProject((s) => s.snap)!;
  const projectId = snap.project.id;
  const [opts, setOpts] = useState<ReportOptions>(() => defaultReportOptions(todayIso()));
  const [ready, setReady] = useState(false);
  const [baseline, setBaseline] = useState<Map<string, string | null> | null>(null);
  const [risks, setRisks] = useState<RiskInput[]>([]);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<"pptx" | "pdf" | null>(null);
  const [width, setWidth] = useState(900);
  const previewRef = useRef<HTMLDivElement>(null);
  const slideRefs = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    setOpts(loadOptions(projectId));
    setReady(true);
  }, [projectId]);
  useEffect(() => {
    if (!ready) return;
    try {
      const { date: _d, ...rest } = opts;
      localStorage.setItem(storageKey(projectId), JSON.stringify(rest));
    } catch {
      /* stockage indisponible : les réglages restent pour la session */
    }
  }, [opts, ready, projectId]);

  useEffect(() => {
    fetch(`/api/projects/${projectId}/baselines?index=0`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { baselines: { index: number }[]; tasks: { taskId: string; finish: string | null }[] } | null) => {
        if (d?.baselines.some((b) => b.index === 0)) setBaseline(new Map(d.tasks.map((t) => [t.taskId, t.finish])));
      })
      .catch(() => undefined);
    fetch(`/api/projects/${projectId}/risks`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { risks: RiskInput[] } | null) => d && setRisks(d.risks))
      .catch(() => undefined);
  }, [projectId]);

  useEffect(() => {
    const el = previewRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  const data = useMemo(() => buildReport(snap, opts, { baseline, risks }), [snap, opts, baseline, risks]);
  const slides = useMemo(() => buildSlides(data, opts), [data, opts]);
  const scale = Math.min(1, Math.max(0.2, (width - 48) / SLIDE_W));

  const set = (patch: Partial<ReportOptions>) => setOpts((o) => ({ ...o, ...patch }));
  const setComment = (k: string, v: string) => setOpts((o) => ({ ...o, comments: { ...o.comments, [k]: v } }));
  const setRag = (k: string, v: Rag | undefined) => setOpts((o) => ({ ...o, rag: { ...o.rag, [k]: v } }));
  const wpChecked = (id: string) => !opts.wpIds || opts.wpIds.includes(id);
  const toggleWp = (id: string) => {
    const all = data.allWorkpackages.map((w) => w.id);
    const cur = new Set(opts.wpIds ?? all);
    if (cur.has(id)) cur.delete(id);
    else cur.add(id);
    set({ wpIds: cur.size === all.length ? null : all.filter((x) => cur.has(x)) });
  };

  const fileBase = (ext: string) => reportFileName(snap.project.code, snap.project.name, opts.date, ext);
  const doPptx = async () => {
    setBusy("pptx");
    try {
      await exportPptx(slides, { title: `${snap.project.name} — Rapport de statut`, author: data.project.manager || "DasoFlow", fileName: fileBase("pptx") });
    } catch (e) {
      console.error(e);
      toast.error("L'export PowerPoint a échoué");
    } finally {
      setBusy(null);
    }
  };
  const doPdf = async () => {
    setBusy("pdf");
    try {
      await document.fonts?.ready;
      await exportPdf(slideRefs.current.slice(0, slides.length).filter(Boolean) as HTMLElement[], fileBase("pdf"));
    } catch (e) {
      console.error(e);
      toast.error("L'export PDF a échoué");
    } finally {
      setBusy(null);
    }
  };

  const textarea = (k: string, placeholder: string, rows = 3) => (
    <textarea className="input w-full py-1.5 text-[12.5px] leading-snug resize-y" rows={rows} placeholder={placeholder} value={opts.comments[k] ?? ""} onChange={(e) => setComment(k, e.target.value)} />
  );

  return (
    <div className="flex-1 min-h-0 flex">
      <aside className="w-[360px] shrink-0 border-r border-line bg-surface flex flex-col min-h-0" aria-label="Configuration du rapport">
        <div className="p-3 border-b border-line space-y-2">
          <div className="flex items-center gap-2">
            <Presentation className="size-4 text-brand" />
            <h2 className="font-semibold">Rapport de statut</h2>
            <span className="ml-auto text-[12px] text-muted tabular">{slides.length} slide{slides.length > 1 ? "s" : ""}</span>
          </div>
          <div className="flex gap-2">
            <button className="btn-primary flex-1 justify-center" onClick={doPptx} disabled={!!busy || !slides.length}>
              {busy === "pptx" ? <Loader2 className="size-3.5 animate-spin" /> : <FileDown className="size-3.5" />} PowerPoint
            </button>
            <button className="btn-outline flex-1 justify-center" onClick={doPdf} disabled={!!busy || !slides.length}>
              {busy === "pdf" ? <Loader2 className="size-3.5 animate-spin" /> : <FileDown className="size-3.5" />} PDF
            </button>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto scroll-thin p-3 space-y-4 text-[12.5px]">
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1">
              <span className="text-muted">Situation au</span>
              <input type="date" className="input h-8 w-full" value={opts.date} onChange={(e) => e.target.value && set({ date: e.target.value })} />
            </label>
            <label className="space-y-1">
              <span className="text-muted">Horizon à venir</span>
              <select className="input h-8 w-full" value={opts.horizonDays} onChange={(e) => set({ horizonDays: Number(e.target.value) })}>
                {[7, 14, 21, 30, 60].map((d) => (
                  <option key={d} value={d}>
                    {d} jours
                  </option>
                ))}
              </select>
            </label>
          </div>

          <section className="space-y-1.5">
            <h3 className="text-[11px] font-semibold uppercase tracking-wide text-muted">Contenu</h3>
            {REPORT_SECTIONS.map((s) => (
              <label key={s.key} className="flex items-start gap-2 rounded px-1 py-1 hover:bg-surface-2 cursor-pointer">
                <input type="checkbox" className="mt-0.5 accent-[var(--brand)]" checked={opts.sections[s.key]} onChange={(e) => set({ sections: { ...opts.sections, [s.key]: e.target.checked } })} />
                <span className="min-w-0">
                  <span className="block font-medium">{s.label}</span>
                  <span className="block text-[11.5px] text-muted">{s.hint}</span>
                </span>
              </label>
            ))}
          </section>

          <section className="space-y-2">
            <div className="flex items-center gap-2">
              <h3 className="text-[11px] font-semibold uppercase tracking-wide text-muted">Projet</h3>
              <span className="ml-auto">
                <RagSelect value={opts.rag.project} auto={data.global.ragAuto} onChange={(v) => setRag("project", v)} />
              </span>
            </div>
            <p className="text-[11.5px] text-muted leading-snug">{data.global.reasons.join(" · ")}</p>
            {textarea("highlights", "Faits marquants de la période…", 4)}
            {textarea("decisions", "Décisions ou soutien attendus du comité…", 3)}
          </section>

          <section className="space-y-1.5">
            <div className="flex items-center gap-2">
              <h3 className="text-[11px] font-semibold uppercase tracking-wide text-muted">{data.project.levelName}s</h3>
              {data.allWorkpackages.length > 0 && (
                <span className="ml-auto flex gap-1">
                  <button className="btn-ghost h-6 px-1.5 text-[11.5px]" onClick={() => set({ wpIds: null })}>
                    Tous
                  </button>
                  <button className="btn-ghost h-6 px-1.5 text-[11.5px]" onClick={() => set({ wpIds: [] })}>
                    Aucun
                  </button>
                </span>
              )}
            </div>
            {!data.allWorkpackages.length && <p className="text-muted text-[11.5px]">Le projet n'a pas d'éléments de niveau 1 avec des enfants.</p>}
            {!opts.sections.workpackages && data.allWorkpackages.length > 0 && <p className="text-[11.5px] text-warning">Section « Un slide par workpackage » désactivée.</p>}
            {data.allWorkpackages.map((w) => {
              const expanded = open.has(w.id);
              return (
                <div key={w.id} className={cn("rounded-md border border-line", !wpChecked(w.id) && "opacity-60")}>
                  <div className="flex items-center gap-1.5 px-1.5 py-1">
                    <input type="checkbox" className="accent-[var(--brand)]" checked={wpChecked(w.id)} onChange={() => toggleWp(w.id)} aria-label={`Inclure ${w.name}`} />
                    <button
                      className="flex-1 min-w-0 flex items-center gap-1 text-left"
                      onClick={() =>
                        setOpen((s) => {
                          const n = new Set(s);
                          if (n.has(w.id)) n.delete(w.id);
                          else n.add(w.id);
                          return n;
                        })
                      }
                      title="Commentaire du lot"
                    >
                      {expanded ? <ChevronDown className="size-3.5 shrink-0 text-muted" /> : <ChevronRight className="size-3.5 shrink-0 text-muted" />}
                      <span className="font-mono text-[11px] text-muted">{w.wbs}</span>
                      <span className="truncate">{w.name}</span>
                      {opts.comments[w.id] && <span className="size-1.5 rounded-full bg-[var(--brand)] shrink-0" title="Commentaire saisi" />}
                    </button>
                    <RagSelect value={opts.rag[w.id]} auto={w.ragAuto} onChange={(v) => setRag(w.id, v)} />
                  </div>
                  {expanded && (
                    <div className="px-2 pb-2 space-y-1">
                      <p className="text-[11.5px] text-muted leading-snug">{w.reasons.join(" · ")}</p>
                      {textarea(w.id, "Commentaire pour ce lot…", 3)}
                    </div>
                  )}
                </div>
              );
            })}
          </section>

          <button
            className="btn-ghost text-[12px] text-muted"
            onClick={() => {
              if (!window.confirm("Effacer les commentaires et les météos imposées de ce rapport ?")) return;
              setOpts(defaultReportOptions(opts.date));
            }}
          >
            <RotateCcw className="size-3.5" /> Réinitialiser le rapport
          </button>
          <p className="text-[11px] text-muted leading-snug">
            Les réglages et commentaires sont mémorisés dans ce navigateur, par projet. Le PowerPoint est entièrement modifiable (textes, tableaux, formes).
          </p>
        </div>
      </aside>

      <div ref={previewRef} className="flex-1 min-w-0 overflow-y-auto scroll-thin bg-surface-2" aria-label="Aperçu des slides">
        <div className="py-5 flex flex-col items-center gap-5">
          {!slides.length && <p className="text-muted mt-10">Cochez au moins une section pour générer le rapport.</p>}
          {slides.map((s, i) => (
            <figure key={s.key} className="m-0">
              <figcaption className="text-[11.5px] text-muted mb-1.5 tabular">
                {i + 1} · {s.title}
              </figcaption>
              <div className="rounded-md shadow-[var(--shadow-pop)] overflow-hidden border border-line bg-white" style={{ width: SLIDE_W * scale, height: SLIDE_H * scale }}>
                <div style={{ transform: `scale(${scale})`, transformOrigin: "0 0", width: SLIDE_W, height: SLIDE_H }}>
                  <SlideView
                    slide={s}
                    ref={(el) => {
                      slideRefs.current[i] = el;
                    }}
                  />
                </div>
              </div>
            </figure>
          ))}
        </div>
      </div>
    </div>
  );
}
