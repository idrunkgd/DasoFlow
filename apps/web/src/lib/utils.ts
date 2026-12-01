import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const fmtDate = new Intl.DateTimeFormat("fr-BE", { day: "2-digit", month: "2-digit", year: "2-digit" });
const fmtDateTime = new Intl.DateTimeFormat("fr-BE", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" });

/** Affiche une date murale "YYYY-MM-DDTHH:mm" sans conversion de fuseau. */
export function formatWall(d: string | null | undefined, withTime = false, locale = "fr"): string {
  if (!d) return "";
  const [date, time = "00:00"] = d.split("T");
  const [y, m, dd] = date!.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  const js = new Date(y!, m! - 1, dd!, hh!, mm!);
  if (locale === "en") {
    return withTime
      ? js.toLocaleString("en-GB", { day: "2-digit", month: "short", year: "2-digit", hour: "2-digit", minute: "2-digit" })
      : js.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "2-digit" });
  }
  return withTime ? fmtDateTime.format(js) : fmtDate.format(js);
}

export function formatDays(min: number | null | undefined, minutesPerDay = 480, suffix = "j"): string {
  if (min === null || min === undefined) return "";
  const v = Math.round((min / minutesPerDay) * 100) / 100;
  return `${String(v).replace(".", ",")} ${suffix}`;
}

export function formatHours(min: number | null | undefined): string {
  if (min === null || min === undefined) return "";
  const v = Math.round((min / 60) * 10) / 10;
  return `${String(v).replace(".", ",")} h`;
}

export function formatMoney(v: number | null | undefined, currency = "EUR") {
  if (v === null || v === undefined) return "";
  return new Intl.NumberFormat("fr-BE", { style: "currency", currency, maximumFractionDigits: 0 }).format(v);
}

export function initialsOf(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0]!.toUpperCase())
    .join("");
}
