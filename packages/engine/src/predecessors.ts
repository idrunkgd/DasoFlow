import type { DependencyType } from "./types";
import { DEFAULT_DURATION_SETTINGS, type DurationSettings, formatLag, parseDuration } from "./duration";

export interface ParsedLink {
  /** Numéro immuable de la tâche (Task.num), indépendant du WBS. */
  num: number;
  type: DependencyType;
  lagMin: number;
}

/** Abréviations anglaises (MS Project EN) et françaises (MS Project FR). */
const TYPE_ALIASES: Record<string, DependencyType> = {
  FS: "FS",
  SS: "SS",
  FF: "FF",
  SF: "SF",
  FD: "FS", // Fin → Début
  DD: "SS", // Début → Début
  DF: "SF", // Début → Fin
};

export class PredecessorSyntaxError extends Error {
  constructor(
    readonly token: string,
    message: string,
  ) {
    super(message);
    this.name = "PredecessorSyntaxError";
  }
}

/**
 * Analyse une colonne Prédécesseurs : "12", "12FS+3j", "15SS-2j", "12FS;15FF+1j", "4DD+2h".
 * Séparateurs acceptés : ";" et ",". Décalage sans unité = jours.
 */
export function parsePredecessors(input: string, settings: DurationSettings = DEFAULT_DURATION_SETTINGS): ParsedLink[] {
  const out: ParsedLink[] = [];
  const tokens = input
    .split(/[;,]/)
    .map((t) => t.trim())
    .filter(Boolean);
  for (const token of tokens) {
    const m = /^(\d+)\s*([a-z]{2})?\s*(?:([+-])\s*(.+))?$/i.exec(token);
    if (!m) throw new PredecessorSyntaxError(token, `Syntaxe de prédécesseur invalide : « ${token} »`);
    const num = Number(m[1]);
    const typeRaw = (m[2] ?? "FS").toUpperCase();
    const type = TYPE_ALIASES[typeRaw];
    if (!type) throw new PredecessorSyntaxError(token, `Type de lien inconnu « ${typeRaw} » (FS, SS, FF, SF)`);
    let lagMin = 0;
    if (m[3]) {
      const d = parseDuration(m[4] ?? "", settings, "d");
      if (!d) throw new PredecessorSyntaxError(token, `Décalage invalide dans « ${token} »`);
      lagMin = m[3] === "-" ? -d.minutes : d.minutes;
    }
    if (out.some((l) => l.num === num)) {
      throw new PredecessorSyntaxError(token, `La tâche ${num} est citée plusieurs fois`);
    }
    out.push({ num, type, lagMin });
  }
  return out;
}

/** Formate des liens comme MS Project : FS sans décalage → "12", sinon "12FS+3j". */
export function formatPredecessors(
  links: ParsedLink[],
  settings: DurationSettings = DEFAULT_DURATION_SETTINGS,
  locale: "fr" | "en" = "fr",
): string {
  return links
    .map((l) => (l.type === "FS" && l.lagMin === 0 ? String(l.num) : `${l.num}${l.type}${formatLag(l.lagMin, settings, locale)}`))
    .join(";");
}
