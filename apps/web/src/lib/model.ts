/**
 * Objets échangés entre le serveur et le client. Un seul instantané de projet alimente
 * toutes les vues (Mind Map, Gantt, Liste, Kanban, Calendrier, Ressources, Tableau de bord).
 * Dates murales au format "YYYY-MM-DDTHH:mm" (voir @dasoflow/engine time.ts).
 */
import type { ConstraintType, DependencyType, SchedulingMode, TaskType } from "@dasoflow/engine";

export type WallDate = string;
export type Role = "ADMIN" | "PM" | "TEAM_LEADER" | "COLLABORATOR" | "VIEWER" | "EXTERNAL";
export type StatusCategory = "TODO" | "IN_PROGRESS" | "WAITING" | "BLOCKED" | "REVIEW" | "DONE" | "CANCELLED";

export interface ProjectDTO {
  id: string;
  code: string;
  name: string;
  description: string;
  clientId: string | null;
  clientName: string | null;
  managerId: string | null;
  startDate: WallDate;
  statusDate: WallDate | null;
  priority: number;
  status: "DRAFT" | "ACTIVE" | "ON_HOLD" | "COMPLETED" | "CANCELLED";
  calendarId: string;
  color: string;
  budget: number | null;
  /** Budget initial des achats (commandes matériel). */
  purchaseBudget: number | null;
  /** Structure du WBS : nom de chaque niveau et niveau à partir duquel les éléments sont des tâches. */
  structure: ProjectStructure;
  currency: string;
  archived: boolean;
  isTemplate: boolean;
  nextTaskNum: number;
  version: number;
}

export interface ProjectStructure {
  levels: string[];
  taskLevel: number;
}
export const DEFAULT_STRUCTURE: ProjectStructure = { levels: ["Workpackage", "Livrable", "Tâche", "Sous-tâche"], taskLevel: 3 };
/** Nom du type d'un élément d'après son niveau (au-delà du dernier nom : le dernier nom). */
export function levelName(st: ProjectStructure, level: number) {
  return st.levels[Math.min(level, st.levels.length) - 1] ?? `Niveau ${level}`;
}

/** Champs éditables d'une tâche. */
export interface TaskFields {
  name: string;
  description: string;
  notes: string;
  mode: SchedulingMode;
  type: TaskType;
  effortDriven: boolean;
  isMilestone: boolean;
  durationMin: number;
  durationEstimated: boolean;
  workMin: number;
  constraintType: ConstraintType;
  constraintDate: WallDate | null;
  deadline: WallDate | null;
  calendarId: string | null;
  manualStart: WallDate | null;
  manualFinish: WallDate | null;
  actualStart: WallDate | null;
  actualFinish: WallDate | null;
  percentComplete: number;
  statusId: string | null;
  priority: number;
  fixedCost: number;
  blockers: string;
}

/** Champs calculés par le moteur : jamais envoyés par le client. */
export interface TaskComputed {
  wbs: string;
  outlineLevel: number;
  isSummary: boolean;
  start: WallDate | null;
  finish: WallDate | null;
  lateStart: WallDate | null;
  lateFinish: WallDate | null;
  totalSlackMin: number | null;
  freeSlackMin: number | null;
  critical: boolean;
  nearCritical: boolean;
  /** Durée calculée (récapitulatives : durée ouvrée entre début et fin). */
  computedDurationMin: number;
  computedWorkMin: number;
  remainingWorkMin: number;
  cost: number;
  rolledPercent: number;
  conflicts: string[];
}

export interface TaskDTO extends TaskFields, TaskComputed {
  id: string;
  num: number;
  parentId: string | null;
  order: number;
}

export interface DependencyDTO {
  id: string;
  predecessorId: string;
  successorId: string;
  type: DependencyType;
  lagMin: number;
}

export interface AssignmentDTO {
  id: string;
  taskId: string;
  resourceId: string;
  units: number;
  workMin: number;
  actualWorkMin: number;
}

export interface ResourceDTO {
  id: string;
  name: string;
  initials: string;
  type: "WORK" | "MATERIAL" | "EQUIPMENT" | "CONTRACTOR";
  jobTitle: string;
  department: string;
  skills: string[];
  calendarId: string | null;
  maxUnits: number;
  costPerHour: number | null;
  color: string;
  active: boolean;
}

export interface CalendarDTO {
  id: string;
  name: string;
  projectId: string | null;
  baseId: string | null;
  week: [number, number][][] | null;
  minutesPerDay: number;
  minutesPerWeek: number;
  daysPerMonth: number;
  isDefault: boolean;
  exceptions: { id: string; name: string; start: string; end: string; working: boolean; intervals: [number, number][] | null }[];
}

export interface StatusDTO {
  id: string;
  name: string;
  category: StatusCategory;
  color: string;
  order: number;
}

export interface LabelDTO {
  id: string;
  name: string;
  color: string;
}

export interface MindMapDTO {
  taskId: string;
  collapsed: boolean;
  color: string | null;
  icon: string | null;
}

export interface MemberDTO {
  userId: string;
  name: string;
  email: string;
  role: Role;
}

export type PurchaseStatus = "PLANNED" | "ORDERED" | "RECEIVED" | "INVOICED" | "CANCELLED";
export const PURCHASE_STATUS: { v: PurchaseStatus; label: string; color: string }[] = [
  { v: "PLANNED", label: "Prévu", color: "#8B8BA7" },
  { v: "ORDERED", label: "Commandé", color: "#3434E8" },
  { v: "RECEIVED", label: "Reçu", color: "#0E9F6E" },
  { v: "INVOICED", label: "Facturé", color: "#202037" },
  { v: "CANCELLED", label: "Annulé", color: "#E5484D" },
];

/** Achat rattaché à une tâche (son « N+1 » dans le Mind Map) ou au projet (taskId nul). */
/** Tranche de facturation d'un achat : pourcentage du montant total, date de sortie prévue. */
export interface PurchaseInstallment {
  id: string;
  label: string;
  /** Part du montant total, 0–100. */
  percent: number;
  /** Date de sortie (facturation / paiement) prévue, AAAA-MM-JJ. */
  date: string | null;
  invoiced: boolean;
}

export interface PurchaseDTO {
  id: string;
  taskId: string | null;
  order: number;
  name: string;
  /** Montant HT total de l'offre, devise du projet. */
  amount: number;
  /** Date de la dépense, AAAA-MM-JJ. */
  date: string | null;
  reference: string;
  supplier: string;
  status: PurchaseStatus;
  notes: string;
  /** Tranches de facturation (vide : tout le montant sort à la date de l'achat). */
  installments: PurchaseInstallment[];
}
export type PurchaseFields = Omit<PurchaseDTO, "id">;

/** Élément de checklist d'une tâche (petites étapes non planifiées, ex. points de contrôle). */
export interface ChecklistItemDTO {
  id: string;
  taskId: string;
  text: string;
  done: boolean;
  order: number;
}

export interface ProjectSnapshot {
  project: ProjectDTO;
  tasks: TaskDTO[];
  dependencies: DependencyDTO[];
  assignments: AssignmentDTO[];
  resources: ResourceDTO[];
  calendars: CalendarDTO[];
  statuses: StatusDTO[];
  labels: LabelDTO[];
  taskLabels: { taskId: string; labelId: string }[];
  mindmap: MindMapDTO[];
  purchases: PurchaseDTO[];
  checklist: ChecklistItemDTO[];
  members: MemberDTO[];
  /** Avertissements du moteur au niveau projet. */
  scheduleConflicts: { code: string; taskId: string; message: string }[];
  projectFinish: WallDate | null;
}

export const EMPTY_COMPUTED: TaskComputed = {
  wbs: "",
  outlineLevel: 1,
  isSummary: false,
  start: null,
  finish: null,
  lateStart: null,
  lateFinish: null,
  totalSlackMin: null,
  freeSlackMin: null,
  critical: false,
  nearCritical: false,
  computedDurationMin: 0,
  computedWorkMin: 0,
  remainingWorkMin: 0,
  cost: 0,
  rolledPercent: 0,
  conflicts: [],
};

export const DEFAULT_TASK_FIELDS: TaskFields = {
  name: "",
  description: "",
  notes: "",
  mode: "AUTO",
  type: "FIXED_UNITS",
  effortDriven: false,
  isMilestone: false,
  durationMin: 480,
  durationEstimated: true,
  workMin: 0,
  constraintType: "ASAP",
  constraintDate: null,
  deadline: null,
  calendarId: null,
  manualStart: null,
  manualFinish: null,
  actualStart: null,
  actualFinish: null,
  percentComplete: 0,
  statusId: null,
  priority: 500,
  fixedCost: 0,
  blockers: "",
};

export const TASK_FIELD_KEYS = Object.keys(DEFAULT_TASK_FIELDS) as (keyof TaskFields)[];

/** Champs qu'un collaborateur peut modifier (suivi opérationnel). */
export const COLLABORATOR_FIELDS: (keyof TaskFields)[] = [
  "notes",
  "description",
  "percentComplete",
  "statusId",
  "actualStart",
  "actualFinish",
  "blockers",
];
