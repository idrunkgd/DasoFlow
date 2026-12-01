"use client";

import { formatLag, formatPredecessors, parseDuration, parsePredecessors, type DurationSettings } from "@dasoflow/engine";
import type { ProjectSnapshot, TaskDTO } from "@/lib/model";
import { newId, type Op } from "@/lib/ops";

export function durationSettings(snap: ProjectSnapshot): DurationSettings {
  const cal = snap.calendars.find((c) => c.id === snap.project.calendarId);
  return { minutesPerDay: cal?.minutesPerDay ?? 480, minutesPerWeek: cal?.minutesPerWeek ?? 2400, daysPerMonth: cal?.daysPerMonth ?? 20 };
}

export function predecessorText(snap: ProjectSnapshot, taskId: string, locale: "fr" | "en" = "fr"): string {
  const num = new Map(snap.tasks.map((t) => [t.id, t.num]));
  const links = snap.dependencies
    .filter((d) => d.successorId === taskId)
    .map((d) => ({ num: num.get(d.predecessorId) ?? 0, type: d.type, lagMin: d.lagMin }))
    .sort((a, b) => a.num - b.num);
  return formatPredecessors(links, durationSettings(snap), locale);
}

export function successorText(snap: ProjectSnapshot, taskId: string, locale: "fr" | "en" = "fr"): string {
  const num = new Map(snap.tasks.map((t) => [t.id, t.num]));
  const s = durationSettings(snap);
  return snap.dependencies
    .filter((d) => d.predecessorId === taskId)
    .map((d) => ({ num: num.get(d.successorId) ?? 0, type: d.type, lagMin: d.lagMin }))
    .sort((a, b) => a.num - b.num)
    .map((l) => (l.type === "FS" && l.lagMin === 0 ? String(l.num) : `${l.num}${l.type}${formatLag(l.lagMin, s, locale)}`))
    .join(";");
}

/** Convertit une saisie "12FS+3j;15SS" en opérations (création / mise à jour / suppression de liens). */
export function predecessorOps(snap: ProjectSnapshot, taskId: string, input: string): Op[] {
  const links = parsePredecessors(input, durationSettings(snap));
  const byNum = new Map(snap.tasks.map((t) => [t.num, t]));
  const current = snap.dependencies.filter((d) => d.successorId === taskId);
  const ops: Op[] = [];
  const keep = new Set<string>();
  for (const l of links) {
    const pred = byNum.get(l.num);
    if (!pred) throw new Error(`La tâche n°${l.num} n'existe pas`);
    const existing = current.find((d) => d.predecessorId === pred.id);
    if (existing) {
      keep.add(existing.id);
      if (existing.type !== l.type || existing.lagMin !== l.lagMin) ops.push({ op: "dep.update", id: existing.id, patch: { type: l.type, lagMin: l.lagMin } });
    } else {
      ops.push({ op: "dep.create", dep: { id: newId(), predecessorId: pred.id, successorId: taskId, type: l.type, lagMin: l.lagMin } });
    }
  }
  for (const d of current) if (!keep.has(d.id)) ops.unshift({ op: "dep.delete", id: d.id });
  return ops;
}

export function parseDurationInput(snap: ProjectSnapshot, input: string): number | null {
  const d = parseDuration(input, durationSettings(snap), "d");
  return d ? Math.max(0, d.minutes) : null;
}

export function parseWorkInput(input: string): number | null {
  const d = parseDuration(input, { minutesPerDay: 480, minutesPerWeek: 2400, daysPerMonth: 20 }, "h");
  return d ? Math.max(0, d.minutes) : null;
}

export function resourceText(snap: ProjectSnapshot, taskId: string): string {
  return snap.assignments
    .filter((a) => a.taskId === taskId)
    .map((a) => {
      const r = snap.resources.find((x) => x.id === a.resourceId);
      return `${r?.name ?? "?"}${a.units !== 1 ? ` [${Math.round(a.units * 100)} %]` : ""}`;
    })
    .join("; ");
}

export function isLate(t: TaskDTO, now = new Date()): boolean {
  if (!t.finish || (t.isSummary ? t.rolledPercent : t.percentComplete) >= 100) return false;
  const iso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}T${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  return t.finish < iso;
}

export function nowWall(): string {
  const n = new Date();
  const p = (x: number) => String(x).padStart(2, "0");
  return `${n.getFullYear()}-${p(n.getMonth() + 1)}-${p(n.getDate())}T${p(n.getHours())}:${p(n.getMinutes())}`;
}

export const CONSTRAINT_LABELS: Record<string, string> = {
  ASAP: "Dès que possible",
  ALAP: "Le plus tard possible",
  MSO: "Doit commencer le",
  MFO: "Doit finir le",
  SNET: "Début au plus tôt le",
  SNLT: "Début au plus tard le",
  FNET: "Fin au plus tôt le",
  FNLT: "Fin au plus tard le",
};

export const TYPE_LABELS: Record<string, string> = {
  FIXED_UNITS: "Unités fixes",
  FIXED_WORK: "Travail fixe",
  FIXED_DURATION: "Durée fixe",
};

export const MODE_LABELS: Record<string, string> = {
  AUTO: "Automatique",
  MANUAL: "Manuel",
  UNSCHEDULED: "Non planifiée",
};
