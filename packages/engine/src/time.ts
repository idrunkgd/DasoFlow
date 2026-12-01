/**
 * Représentation du temps dans le moteur.
 *
 * Le moteur manipule exclusivement des « minutes murales » (wall-clock minutes) :
 * le nombre de minutes écoulées depuis 1970-01-01T00:00 dans le fuseau du projet,
 * SANS conversion de fuseau. Un instant `t` est donc un entier, et
 *   - le jour  = Math.floor(t / 1440)
 *   - l'heure  = t % 1440 (minutes depuis minuit)
 *
 * Ce choix rend tous les calculs déterministes (pas d'heure d'été, pas de
 * dépendance à l'horloge de la machine). La couche persistance stocke ces
 * valeurs dans des colonnes `timestamp` interprétées comme heure locale du projet.
 */

export const MINUTES_PER_DAY_CLOCK = 1440;

/** Minutes murales → Date JS dont les champs UTC portent l'heure locale du projet. */
export function toDate(t: number): Date {
  return new Date(t * 60_000);
}

/** Date JS (champs UTC = heure locale du projet) → minutes murales. */
export function fromDate(d: Date): number {
  return Math.round(d.getTime() / 60_000);
}

/** "2026-03-02" ou "2026-03-02T08:30" → minutes murales. */
export function parseLocal(iso: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?$/.exec(iso.trim());
  if (!m) throw new Error(`Date invalide : ${iso}`);
  const [, y, mo, d, h, mi] = m;
  const ms = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h ?? 0), Number(mi ?? 0));
  return ms / 60_000;
}

/** Minutes murales → "2026-03-02T08:30". */
export function formatLocal(t: number): string {
  const d = toDate(t);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}T${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

/** Minutes murales → "2026-03-02". */
export function formatDay(t: number): string {
  return formatLocal(t).slice(0, 10);
}

export function dayIndex(t: number): number {
  return Math.floor(t / MINUTES_PER_DAY_CLOCK);
}

/** 0 = dimanche … 6 = samedi (1970-01-01 était un jeudi). */
export function weekday(day: number): number {
  return (((day + 4) % 7) + 7) % 7;
}

/** "YYYY-MM-DD" → index de jour. */
export function dayFromIso(iso: string): number {
  return dayIndex(parseLocal(iso));
}

export function isoFromDay(day: number): string {
  return formatDay(day * MINUTES_PER_DAY_CLOCK);
}
