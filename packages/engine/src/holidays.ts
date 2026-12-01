import type { CalendarDef, CalendarException } from "./calendar";
import { STANDARD_WEEK } from "./calendar";
import { isoFromDay, dayFromIso } from "./time";

/** Dimanche de Pâques (algorithme de Meeus/Jones/Butcher, calendrier grégorien). */
export function easterSunday(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Les 10 jours fériés légaux belges. */
export function belgianHolidays(year: number): CalendarException[] {
  const easter = dayFromIso(easterSunday(year));
  const fixed: [string, string][] = [
    [`${year}-01-01`, "Jour de l'an"],
    [`${year}-05-01`, "Fête du Travail"],
    [`${year}-07-21`, "Fête nationale"],
    [`${year}-08-15`, "Assomption"],
    [`${year}-11-01`, "Toussaint"],
    [`${year}-11-11`, "Armistice"],
    [`${year}-12-25`, "Noël"],
  ];
  const movable: [number, string][] = [
    [easter + 1, "Lundi de Pâques"],
    [easter + 39, "Ascension"],
    [easter + 50, "Lundi de Pentecôte"],
  ];
  return [
    ...fixed.map(([d, name]) => ({ start: d, end: d, working: false, name })),
    ...movable.map(([d, name]) => ({ start: isoFromDay(d), end: isoFromDay(d), working: false, name })),
  ].sort((a, b) => a.start.localeCompare(b.start));
}

/** Calendrier belge par défaut : 5 × 8 h, jours fériés légaux sur la plage d'années donnée. */
export function belgianCalendar(id = "be-standard", fromYear = 2024, toYear = 2035): CalendarDef {
  const exceptions: CalendarException[] = [];
  for (let y = fromYear; y <= toYear; y++) exceptions.push(...belgianHolidays(y));
  return {
    id,
    name: "Belgique — Standard 40 h",
    week: STANDARD_WEEK.map((d) => [...d]),
    exceptions,
    minutesPerDay: 480,
    minutesPerWeek: 2400,
    daysPerMonth: 20,
  };
}
