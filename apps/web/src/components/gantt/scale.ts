export type Zoom = "day" | "week" | "month" | "quarter" | "year";

export const PX_PER_DAY: Record<Zoom, number> = { day: 38, week: 15, month: 4.4, quarter: 1.6, year: 0.6 };
export const ZOOMS: Zoom[] = ["day", "week", "month", "quarter", "year"];
/** Zoom continu : bornes en pixels par jour. */
export const MIN_PX = 0.3;
export const MAX_PX = 60;
export const clampPx = (px: number) => Math.min(MAX_PX, Math.max(MIN_PX, px));

/** Graduation adaptée à un zoom continu (pixels par jour). */
export function levelForPx(px: number): Zoom {
  return px >= 24 ? "day" : px >= 6.5 ? "week" : px >= 2.4 ? "month" : px >= 0.95 ? "quarter" : "year";
}

export const ZOOM_LABEL: Record<Zoom, string> = { day: "Jour", week: "Semaine", month: "Mois", quarter: "Trimestre", year: "Année" };

const MONTHS_FR = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
const MONTHS_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WD_FR = ["D", "L", "M", "M", "J", "V", "S"];
const WD_EN = ["S", "M", "T", "W", "T", "F", "S"];

export interface Tick {
  x: number;
  w: number;
  label: string;
}

/** Date UTC d'un index de jour (minutes murales / 1440). */
const dateOfDay = (d: number) => new Date(d * 86_400_000);

/** Numéro de semaine ISO 8601. */
export function isoWeek(d: Date): number {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return Math.ceil(((t.getTime() - y0.getTime()) / 86_400_000 + 1) / 7);
}

export function buildTicks(zoom: Zoom, fromDay: number, toDay: number, locale: "fr" | "en", pxPerDay?: number) {
  const px = pxPerDay ?? PX_PER_DAY[zoom];
  const M = locale === "fr" ? MONTHS_FR : MONTHS_EN;
  const W = locale === "fr" ? WD_FR : WD_EN;
  const x = (d: number) => (d - fromDay) * px;
  const top: Tick[] = [];
  const bottom: Tick[] = [];

  const push = (arr: Tick[], startDay: number, endDay: number, label: string) => {
    const s = Math.max(startDay, fromDay);
    const e = Math.min(endDay, toDay);
    if (e > s) arr.push({ x: x(s), w: (e - s) * px, label });
  };
  const monthStart = (y: number, m: number) => Math.floor(Date.UTC(y, m, 1) / 86_400_000);

  const d0 = dateOfDay(fromDay);
  const d1 = dateOfDay(toDay);
  if (zoom === "day" || zoom === "week") {
    // Semaines (lundi) en haut pour le zoom jour, mois en haut pour le zoom semaine.
    const firstMonday = fromDay - ((dateOfDay(fromDay).getUTCDay() + 6) % 7);
    if (zoom === "day") {
      for (let d = firstMonday; d < toDay; d += 7) {
        const dt = dateOfDay(d);
        push(top, d, d + 7, `S${isoWeek(dt)} · ${dt.getUTCDate()} ${M[dt.getUTCMonth()]} ${dt.getUTCFullYear()}`);
      }
      for (let d = fromDay; d < toDay; d++) {
        const dt = dateOfDay(d);
        push(bottom, d, d + 1, `${W[dt.getUTCDay()]} ${dt.getUTCDate()}`);
      }
    } else {
      for (let y = d0.getUTCFullYear(), m = d0.getUTCMonth(); monthStart(y, m) < toDay; m === 11 ? ((m = 0), y++) : m++) {
        push(top, monthStart(y, m), monthStart(m === 11 ? y + 1 : y, (m + 1) % 12), `${M[m]} ${y}`);
      }
      for (let d = firstMonday; d < toDay; d += 7) {
        const dt = dateOfDay(d);
        push(bottom, d, d + 7, `S${isoWeek(dt)} · ${dt.getUTCDate()}`);
      }
    }
  } else if (zoom === "month") {
    for (let y = d0.getUTCFullYear(); y <= d1.getUTCFullYear(); y++) {
      for (let q = 0; q < 4; q++) push(top, monthStart(y, q * 3), monthStart(q === 3 ? y + 1 : y, ((q + 1) * 3) % 12), `T${q + 1} ${y}`);
    }
    for (let y = d0.getUTCFullYear(), m = d0.getUTCMonth(); monthStart(y, m) < toDay; m === 11 ? ((m = 0), y++) : m++) {
      push(bottom, monthStart(y, m), monthStart(m === 11 ? y + 1 : y, (m + 1) % 12), M[m]!);
    }
  } else if (zoom === "quarter") {
    for (let y = d0.getUTCFullYear(); y <= d1.getUTCFullYear(); y++) {
      push(top, monthStart(y, 0), monthStart(y + 1, 0), String(y));
      for (let q = 0; q < 4; q++) push(bottom, monthStart(y, q * 3), monthStart(q === 3 ? y + 1 : y, ((q + 1) * 3) % 12), `T${q + 1}`);
    }
  } else {
    const dec = Math.floor(d0.getUTCFullYear() / 10) * 10;
    for (let y = dec; y <= d1.getUTCFullYear(); y += 10) push(top, monthStart(y, 0), monthStart(y + 10, 0), `${y}–${y + 9}`);
    for (let y = d0.getUTCFullYear(); y <= d1.getUTCFullYear(); y++) push(bottom, monthStart(y, 0), monthStart(y + 1, 0), String(y));
  }
  return { top, bottom };
}
