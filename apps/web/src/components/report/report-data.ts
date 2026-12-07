"use client";

import { useEffect, useState } from "react";
import { defaultReportOptions, todayIso, type ReportOptions, type RiskInput } from "@/lib/report";

/** Réglages du rapport : mémorisés dans le navigateur, par projet (partagés entre l'onglet Rapport et la présentation). */
export const reportStorageKey = (id: string) => `dasoflow.report.v1.${id}`;

export function loadReportOptions(projectId: string, date?: string): ReportOptions {
  const def = defaultReportOptions(date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : todayIso());
  try {
    const raw = localStorage.getItem(reportStorageKey(projectId));
    if (!raw) return def;
    const saved = JSON.parse(raw) as Partial<ReportOptions>;
    // La date n'est pas mémorisée : un rapport se fait toujours « à date » (ou à la date passée dans l'URL).
    return { ...def, ...saved, date: def.date, sections: { ...def.sections, ...saved.sections }, rag: saved.rag ?? {}, comments: saved.comments ?? {} };
  } catch {
    return def;
  }
}

export function saveReportOptions(projectId: string, opts: ReportOptions) {
  try {
    const { date: _d, ...rest } = opts;
    localStorage.setItem(reportStorageKey(projectId), JSON.stringify(rest));
  } catch {
    /* stockage indisponible : les réglages restent pour la session */
  }
}

/** Baseline 0 (fin par tâche) et registre des risques, nécessaires au rapport. */
export function useReportExtras(projectId: string) {
  const [baseline, setBaseline] = useState<Map<string, string | null> | null>(null);
  const [risks, setRisks] = useState<RiskInput[]>([]);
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
  return { baseline, risks };
}
