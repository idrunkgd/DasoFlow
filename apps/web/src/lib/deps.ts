import type { DependencyDTO } from "./model";

/** Phrase lisible : « Réalisation commence 5 j après la fin de Étude ». */
export function describeDep(type: DependencyDTO["type"], lagMin: number, pred: string, succ: string) {
  const verb = type === "FS" || type === "SS" ? "commence" : "finit";
  const anchor = type === "FS" || type === "FF" ? "la fin" : "le début";
  const days = Math.abs(lagMin) / 480;
  const n = Number.isInteger(days) ? String(days) : days.toFixed(1).replace(".", ",");
  const when = lagMin === 0 ? `${type === "SS" || type === "FF" ? "en même temps que" : "après"} ${anchor}` : `${n} j ${lagMin > 0 ? "après" : "avant"} ${anchor}`;
  const phrase = lagMin === 0 && (type === "SS" || type === "FF") ? `${succ} ${verb} en même temps que ${pred}` : `${succ} ${verb} ${when} de ${pred}`;
  return phrase;
}
