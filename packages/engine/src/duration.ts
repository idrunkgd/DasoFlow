/**
 * Durées et décalages. Stockage en minutes ouvrées. Conversion selon le calendrier :
 *   1 h = 60 min, 1 j = minutesPerDay, 1 sem = minutesPerWeek, 1 mois = daysPerMonth × minutesPerDay.
 */

export type DurationUnit = "min" | "h" | "d" | "w" | "mo";

export interface DurationSettings {
  minutesPerDay: number;
  minutesPerWeek: number;
  daysPerMonth: number;
}

export const DEFAULT_DURATION_SETTINGS: DurationSettings = {
  minutesPerDay: 480,
  minutesPerWeek: 2400,
  daysPerMonth: 20,
};

const UNIT_ALIASES: Record<string, DurationUnit> = {
  m: "min",
  min: "min",
  mn: "min",
  minute: "min",
  minutes: "min",
  h: "h",
  hr: "h",
  hrs: "h",
  heure: "h",
  heures: "h",
  hour: "h",
  hours: "h",
  j: "d",
  jr: "d",
  jour: "d",
  jours: "d",
  d: "d",
  day: "d",
  days: "d",
  s: "w",
  sem: "w",
  semaine: "w",
  semaines: "w",
  w: "w",
  wk: "w",
  week: "w",
  weeks: "w",
  mo: "mo",
  mois: "mo",
  month: "mo",
  months: "mo",
};

export function unitMinutes(unit: DurationUnit, s: DurationSettings = DEFAULT_DURATION_SETTINGS): number {
  switch (unit) {
    case "min":
      return 1;
    case "h":
      return 60;
    case "d":
      return s.minutesPerDay;
    case "w":
      return s.minutesPerWeek;
    case "mo":
      return s.daysPerMonth * s.minutesPerDay;
  }
}

export interface ParsedDuration {
  minutes: number;
  unit: DurationUnit;
  estimated: boolean;
}

/**
 * Analyse "5j", "3,5 h", "2 sem", "1mo", "45min", "10" (jours par défaut), "5j?" (estimée).
 * Retourne null si la saisie est invalide.
 */
export function parseDuration(
  input: string,
  settings: DurationSettings = DEFAULT_DURATION_SETTINGS,
  defaultUnit: DurationUnit = "d",
): ParsedDuration | null {
  const raw = input.trim().toLowerCase();
  if (!raw) return null;
  const estimated = raw.endsWith("?");
  const body = estimated ? raw.slice(0, -1).trim() : raw;
  const m = /^([+-]?\d+(?:[.,]\d+)?)\s*([a-zé]*)$/.exec(body);
  if (!m) return null;
  const value = Number(m[1]!.replace(",", "."));
  if (!Number.isFinite(value)) return null;
  const unitRaw = m[2] ?? "";
  const unit = unitRaw ? UNIT_ALIASES[unitRaw] : defaultUnit;
  if (!unit) return null;
  return { minutes: Math.round(value * unitMinutes(unit, settings)), unit, estimated };
}

const LABELS: Record<"fr" | "en", Record<DurationUnit, string>> = {
  fr: { min: "min", h: "h", d: "j", w: "sem", mo: "mois" },
  en: { min: "m", h: "h", d: "d", w: "w", mo: "mo" },
};

function trimNumber(n: number): string {
  return String(Math.round(n * 100) / 100);
}

/** Formate des minutes dans l'unité choisie : 2400 → "5 j". */
export function formatDuration(
  minutes: number,
  unit: DurationUnit = "d",
  settings: DurationSettings = DEFAULT_DURATION_SETTINGS,
  locale: "fr" | "en" = "fr",
): string {
  const value = minutes / unitMinutes(unit, settings);
  return `${trimNumber(value)} ${LABELS[locale][unit]}`;
}

/** Formate un travail en heures : 4800 → "80 h". */
export function formatWork(minutes: number): string {
  return `${trimNumber(minutes / 60)} h`;
}

/** Formate un décalage signé compact : 1440 → "+3j", -960 → "-2j". */
export function formatLag(
  minutes: number,
  settings: DurationSettings = DEFAULT_DURATION_SETTINGS,
  locale: "fr" | "en" = "fr",
): string {
  if (minutes === 0) return "";
  const abs = Math.abs(minutes);
  const sign = minutes < 0 ? "-" : "+";
  const units: DurationUnit[] = ["w", "d", "h", "min"];
  for (const u of units) {
    const um = unitMinutes(u, settings);
    if (abs % um === 0) return `${sign}${abs / um}${LABELS[locale][u]}`;
  }
  return `${sign}${trimNumber(abs / settings.minutesPerDay)}${LABELS[locale].d}`;
}
