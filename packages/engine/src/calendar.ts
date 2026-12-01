import { MINUTES_PER_DAY_CLOCK, dayFromIso, dayIndex, weekday } from "./time";

/** Intervalle de travail [début, fin) en minutes depuis minuit. */
export type Interval = readonly [number, number];

export interface CalendarException {
  /** Premier jour concerné, "YYYY-MM-DD" inclus. */
  start: string;
  /** Dernier jour concerné, "YYYY-MM-DD" inclus. */
  end: string;
  /** false = jour chômé (férié, congé, absence) ; true = horaires spécifiques. */
  working: boolean;
  /** Horaires appliqués si working = true. */
  intervals?: Interval[];
  name?: string;
}

export interface CalendarDef {
  id: string;
  name: string;
  /**
   * Semaine type, index 0 = dimanche … 6 = samedi. `null` = hériter du calendrier de base.
   * Un intervalle peut dépasser minuit (travail de nuit) en le découpant en deux
   * jours : [1320, 1440] le jour J et [0, 360] le jour J+1.
   */
  week: Interval[][] | null;
  exceptions: CalendarException[];
  /** Calendrier dont on hérite (ex. calendrier ressource basé sur le calendrier projet). */
  baseId?: string | null;
  /** Conversion des durées : 1 j = minutesPerDay minutes ouvrées. */
  minutesPerDay?: number;
  minutesPerWeek?: number;
  daysPerMonth?: number;
}

export interface TimeSource {
  readonly id: string;
  readonly minutesPerDay: number;
  readonly minutesPerWeek: number;
  readonly daysPerMonth: number;
  dayIntervals(day: number): readonly Interval[];
}

const MAX_SEARCH_DAYS = 366 * 20;

function normalize(intervals: readonly Interval[]): Interval[] {
  const sorted = intervals
    .filter(([s, e]) => e > s)
    .map(([s, e]) => [Math.max(0, s), Math.min(MINUTES_PER_DAY_CLOCK, e)] as const)
    .sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  for (const [s, e] of sorted) {
    const last = out[out.length - 1];
    if (last && s <= last[1]) last[1] = Math.max(last[1], e);
    else out.push([s, e]);
  }
  return out;
}

function intersectIntervals(a: readonly Interval[], b: readonly Interval[]): Interval[] {
  const out: Interval[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    const ai = a[i]!;
    const bj = b[j]!;
    const s = Math.max(ai[0], bj[0]);
    const e = Math.min(ai[1], bj[1]);
    if (e > s) out.push([s, e]);
    if (ai[1] < bj[1]) i++;
    else j++;
  }
  return out;
}

/**
 * Calendrier de travail résolu. Toutes les opérations de date du moteur passent par ici.
 */
export class WorkCalendar implements TimeSource {
  readonly id: string;
  readonly minutesPerDay: number;
  readonly minutesPerWeek: number;
  readonly daysPerMonth: number;
  private readonly week: Interval[][];
  private readonly exceptionDays = new Map<number, Interval[]>();
  private readonly cache = new Map<number, readonly Interval[]>();
  private readonly minutesCache = new Map<number, number>();
  private readonly source?: TimeSource[];

  constructor(
    id: string,
    week: Interval[][],
    exceptions: CalendarException[],
    opts: { minutesPerDay?: number; minutesPerWeek?: number; daysPerMonth?: number } = {},
    source?: TimeSource[],
  ) {
    this.id = id;
    this.week = Array.from({ length: 7 }, (_, d) => normalize(week[d] ?? []));
    this.minutesPerDay = opts.minutesPerDay ?? 480;
    this.minutesPerWeek = opts.minutesPerWeek ?? this.minutesPerDay * 5;
    this.daysPerMonth = opts.daysPerMonth ?? 20;
    this.source = source;
    // Les exceptions sont appliquées dans l'ordre : la dernière gagne.
    for (const ex of exceptions) {
      const from = dayFromIso(ex.start);
      const to = dayFromIso(ex.end);
      for (let d = from; d <= to; d++) {
        this.exceptionDays.set(d, ex.working ? normalize(ex.intervals ?? []) : []);
      }
    }
    if (!source && this.week.every((d) => d.length === 0) && exceptions.every((e) => !e.working)) {
      throw new Error(`Le calendrier ${id} ne contient aucune période ouvrée`);
    }
  }

  /** Calendrier intersection (ex. calendrier tâche ∩ calendrier ressource). */
  static intersect(id: string, a: TimeSource, b: TimeSource): WorkCalendar {
    return new WorkCalendar(
      id,
      [],
      [],
      { minutesPerDay: a.minutesPerDay, minutesPerWeek: a.minutesPerWeek, daysPerMonth: a.daysPerMonth },
      [a, b],
    );
  }

  dayIntervals(day: number): readonly Interval[] {
    const hit = this.cache.get(day);
    if (hit) return hit;
    let res: readonly Interval[];
    if (this.source) {
      res = this.source.reduce<readonly Interval[]>(
        (acc, src, idx) => (idx === 0 ? src.dayIntervals(day) : intersectIntervals(acc, src.dayIntervals(day))),
        [],
      );
    } else {
      res = this.exceptionDays.get(day) ?? this.week[weekday(day)]!;
    }
    this.cache.set(day, res);
    return res;
  }

  dayWorkingMinutes(day: number): number {
    const hit = this.minutesCache.get(day);
    if (hit !== undefined) return hit;
    let sum = 0;
    for (const [s, e] of this.dayIntervals(day)) sum += e - s;
    this.minutesCache.set(day, sum);
    return sum;
  }

  isWorkingDay(day: number): boolean {
    return this.dayWorkingMinutes(day) > 0;
  }

  /** Premier instant ≥ t suivi de temps ouvré. Un instant en fin de période est reporté à la période suivante. */
  nextWorkingTime(t: number): number {
    let day = dayIndex(t);
    let m = t - day * MINUTES_PER_DAY_CLOCK;
    for (let i = 0; i < MAX_SEARCH_DAYS; i++, day++, m = 0) {
      for (const [s, e] of this.dayIntervals(day)) {
        if (e > m) return day * MINUTES_PER_DAY_CLOCK + Math.max(s, m);
      }
    }
    throw new Error(`Calendrier ${this.id} : aucune période ouvrée trouvée après ${t}`);
  }

  /** Dernier instant ≤ t précédé de temps ouvré. Un instant en début de période est ramené à la fin de la précédente. */
  prevWorkingEnd(t: number): number {
    let day = dayIndex(t);
    let m = t - day * MINUTES_PER_DAY_CLOCK;
    if (m === 0) {
      day -= 1;
      m = MINUTES_PER_DAY_CLOCK;
    }
    for (let i = 0; i < MAX_SEARCH_DAYS; i++, day--, m = MINUTES_PER_DAY_CLOCK) {
      const iv = this.dayIntervals(day);
      for (let k = iv.length - 1; k >= 0; k--) {
        const [s, e] = iv[k]!;
        if (s < m) return day * MINUTES_PER_DAY_CLOCK + Math.min(e, m);
      }
    }
    throw new Error(`Calendrier ${this.id} : aucune période ouvrée trouvée avant ${t}`);
  }

  /** Vrai si t se trouve à l'intérieur d'une période ouvrée ou exactement à sa fin. */
  isWorkingInstantOrEnd(t: number): boolean {
    const day = dayIndex(t);
    const m = t - day * MINUTES_PER_DAY_CLOCK;
    for (const [s, e] of this.dayIntervals(day)) if (m >= s && m <= e) return true;
    if (m === 0) {
      const prev = this.dayIntervals(day - 1);
      const last = prev[prev.length - 1];
      if (last && last[1] === MINUTES_PER_DAY_CLOCK) return true;
    }
    return false;
  }

  /**
   * Ajoute `minutes` de temps ouvré à t. La fin tombe en fin de période si le travail s'y
   * termine exactement (une tâche de 1 j commençant lundi 08:00 finit lundi 17:00).
   */
  addWorking(t: number, minutes: number): number {
    if (minutes < 0) return this.subtractWorking(t, -minutes);
    if (minutes === 0) return t;
    let remaining = minutes;
    let day = dayIndex(t);
    let m = t - day * MINUTES_PER_DAY_CLOCK;
    for (let i = 0; i < MAX_SEARCH_DAYS * 4; i++, day++, m = 0) {
      const dm = this.dayWorkingMinutes(day);
      if (dm === 0) continue;
      // Chemin rapide : journée entière disponible et insuffisante.
      if (m === 0 && remaining > dm) {
        remaining -= dm;
        continue;
      }
      for (const [s, e] of this.dayIntervals(day)) {
        if (e <= m) continue;
        const from = Math.max(s, m);
        const avail = e - from;
        if (remaining <= avail) return day * MINUTES_PER_DAY_CLOCK + from + remaining;
        remaining -= avail;
      }
    }
    throw new Error(`Calendrier ${this.id} : dépassement lors de l'ajout de ${minutes} min`);
  }

  /** Retire `minutes` de temps ouvré à t (calcul à rebours). */
  subtractWorking(t: number, minutes: number): number {
    if (minutes < 0) return this.addWorking(t, -minutes);
    if (minutes === 0) return t;
    let remaining = minutes;
    let day = dayIndex(t);
    let m = t - day * MINUTES_PER_DAY_CLOCK;
    if (m === 0) {
      day -= 1;
      m = MINUTES_PER_DAY_CLOCK;
    }
    for (let i = 0; i < MAX_SEARCH_DAYS * 4; i++, day--, m = MINUTES_PER_DAY_CLOCK) {
      const dm = this.dayWorkingMinutes(day);
      if (dm === 0) continue;
      if (m === MINUTES_PER_DAY_CLOCK && remaining > dm) {
        remaining -= dm;
        continue;
      }
      const iv = this.dayIntervals(day);
      for (let k = iv.length - 1; k >= 0; k--) {
        const [s, e] = iv[k]!;
        if (s >= m) continue;
        const to = Math.min(e, m);
        const avail = to - s;
        if (remaining <= avail) return day * MINUTES_PER_DAY_CLOCK + to - remaining;
        remaining -= avail;
      }
    }
    throw new Error(`Calendrier ${this.id} : dépassement lors du retrait de ${minutes} min`);
  }

  /** Temps ouvré entre a et b (négatif si b < a). */
  workingBetween(a: number, b: number): number {
    if (b < a) return -this.workingBetween(b, a);
    if (a === b) return 0;
    const da = dayIndex(a);
    const db = dayIndex(b);
    const ma = a - da * MINUTES_PER_DAY_CLOCK;
    const mb = b - db * MINUTES_PER_DAY_CLOCK;
    const overlap = (day: number, from: number, to: number) => {
      let sum = 0;
      for (const [s, e] of this.dayIntervals(day)) {
        const lo = Math.max(s, from);
        const hi = Math.min(e, to);
        if (hi > lo) sum += hi - lo;
      }
      return sum;
    };
    if (da === db) return overlap(da, ma, mb);
    let sum = overlap(da, ma, MINUTES_PER_DAY_CLOCK);
    for (let d = da + 1; d < db; d++) sum += this.dayWorkingMinutes(d);
    sum += overlap(db, 0, mb);
    return sum;
  }
}

/** Construit les calendriers résolus (héritage baseId inclus). */
export function buildCalendars(defs: CalendarDef[]): Map<string, WorkCalendar> {
  const byId = new Map(defs.map((d) => [d.id, d]));
  const out = new Map<string, WorkCalendar>();
  const resolving = new Set<string>();

  const resolve = (id: string): WorkCalendar => {
    const done = out.get(id);
    if (done) return done;
    const def = byId.get(id);
    if (!def) throw new Error(`Calendrier inconnu : ${id}`);
    if (resolving.has(id)) throw new Error(`Héritage circulaire de calendriers : ${id}`);
    resolving.add(id);
    let week = def.week;
    let exceptions = def.exceptions;
    let opts = { minutesPerDay: def.minutesPerDay, minutesPerWeek: def.minutesPerWeek, daysPerMonth: def.daysPerMonth };
    if (def.baseId) {
      const baseDef = byId.get(def.baseId);
      resolve(def.baseId);
      const chain: CalendarDef[] = [];
      let cur: CalendarDef | undefined = baseDef;
      while (cur) {
        chain.unshift(cur);
        cur = cur.baseId ? byId.get(cur.baseId) : undefined;
      }
      week = week ?? chain.reduce<Interval[][] | null>((acc, c) => c.week ?? acc, null);
      exceptions = [...chain.flatMap((c) => c.exceptions), ...def.exceptions];
      opts = {
        minutesPerDay: def.minutesPerDay ?? baseDef?.minutesPerDay,
        minutesPerWeek: def.minutesPerWeek ?? baseDef?.minutesPerWeek,
        daysPerMonth: def.daysPerMonth ?? baseDef?.daysPerMonth,
      };
    }
    const cal = new WorkCalendar(id, week ?? [], exceptions, opts);
    out.set(id, cal);
    resolving.delete(id);
    return cal;
  };

  for (const d of defs) resolve(d.id);
  return out;
}

/** Semaine standard : lundi–vendredi 08:00–12:00 / 13:00–17:00. */
export const STANDARD_WEEK: Interval[][] = [
  [],
  [[480, 720], [780, 1020]],
  [[480, 720], [780, 1020]],
  [[480, 720], [780, 1020]],
  [[480, 720], [780, 1020]],
  [[480, 720], [780, 1020]],
  [],
];

/** Semaine continue 24/7 (équipements, travail posté). */
export const CONTINUOUS_WEEK: Interval[][] = Array.from({ length: 7 }, () => [[0, 1440] as const]);
