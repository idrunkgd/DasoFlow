export type DependencyType = "FS" | "SS" | "FF" | "SF";
export type SchedulingMode = "AUTO" | "MANUAL" | "UNSCHEDULED";
export type TaskType = "FIXED_UNITS" | "FIXED_WORK" | "FIXED_DURATION";
export type ConstraintType =
  | "ASAP" // Dès que possible
  | "ALAP" // Le plus tard possible
  | "MSO" // Doit commencer le
  | "MFO" // Doit finir le
  | "SNET" // Début au plus tôt le
  | "SNLT" // Début au plus tard le
  | "FNET" // Fin au plus tôt le
  | "FNLT"; // Fin au plus tard le

/** Tâche telle que vue par le moteur. Toutes les dates sont en minutes murales (voir time.ts). */
export interface EngineTask {
  id: string;
  /** Numéro immuable dans le projet (utilisé par la syntaxe 12FS+3j). */
  num: number;
  parentId: string | null;
  /** Ordre parmi les frères (nombre réel pour insertions sans renumérotation). */
  order: number;
  name?: string;
  mode: SchedulingMode;
  type: TaskType;
  effortDriven: boolean;
  isMilestone: boolean;
  /** Durée en minutes ouvrées. */
  durationMin: number;
  /** Travail estimé sans affectation (minutes). Ignoré si des affectations existent. */
  workMin?: number;
  constraintType: ConstraintType;
  constraintDate: number | null;
  deadline: number | null;
  calendarId: string | null;
  /** Dates saisies pour le mode manuel. */
  manualStart: number | null;
  manualFinish: number | null;
  actualStart: number | null;
  actualFinish: number | null;
  /** 0–100 */
  percentComplete: number;
  fixedCost?: number;
}

export interface EngineDependency {
  id: string;
  predecessorId: string;
  successorId: string;
  type: DependencyType;
  /** Décalage en minutes ouvrées (négatif = avance). */
  lagMin: number;
}

export interface EngineResource {
  id: string;
  calendarId: string | null;
  /** Capacité maximale (1 = 100 %). */
  maxUnits: number;
  /** Coût horaire standard, facultatif. */
  costPerHour?: number;
}

export interface EngineAssignment {
  id: string;
  taskId: string;
  resourceId: string;
  /** Unités d'affectation (1 = 100 %). */
  units: number;
  /** Travail affecté en minutes. */
  workMin: number;
  actualWorkMin?: number;
}

export type ConflictCode =
  | "CYCLE"
  | "CONSTRAINT_CONFLICT"
  | "DEADLINE_MISSED"
  | "LINK_TO_UNSCHEDULED"
  | "LINK_SUMMARY_UNSUPPORTED"
  | "LINK_TO_ANCESTOR"
  | "NEGATIVE_SLACK";

export interface Conflict {
  code: ConflictCode;
  taskId: string;
  message: string;
  dependencyId?: string;
}

export interface ScheduleInput {
  projectStart: number;
  projectCalendarId: string;
  calendars: import("./calendar").CalendarDef[];
  tasks: EngineTask[];
  dependencies: EngineDependency[];
  resources?: EngineResource[];
  assignments?: EngineAssignment[];
  /** Marge en dessous de laquelle une tâche est critique (minutes, défaut 0). */
  criticalSlackMin?: number;
  /** Marge en dessous de laquelle une tâche est « proche du critique » (défaut 2 j). */
  nearCriticalSlackMin?: number;
}

export interface TaskResult {
  id: string;
  wbs: string;
  outlineLevel: number;
  isSummary: boolean;
  scheduled: boolean;
  start: number | null;
  finish: number | null;
  durationMin: number;
  earlyStart: number | null;
  earlyFinish: number | null;
  lateStart: number | null;
  lateFinish: number | null;
  totalSlackMin: number | null;
  freeSlackMin: number | null;
  critical: boolean;
  nearCritical: boolean;
  workMin: number;
  actualWorkMin: number;
  remainingWorkMin: number;
  cost: number;
  percentComplete: number;
  conflicts: Conflict[];
}

export interface ScheduleResult {
  tasks: Map<string, TaskResult>;
  projectStart: number;
  projectFinish: number;
  /** Tâches feuilles critiques triées par date de début. */
  criticalPath: string[];
  conflicts: Conflict[];
  /** Ordre d'affichage hiérarchique (parcours en profondeur). */
  outline: string[];
  durationMs: number;
}
