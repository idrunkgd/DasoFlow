/** Registre des points ouverts (RIDA) : définitions partagées par l'écran, l'API et l'export Excel. */

export const OP_TYPES = {
  QUESTION: { label: "Question", short: "Q", color: "#3434E8" },
  ACTION: { label: "Action", short: "A", color: "#0E9F6E" },
  DECISION: { label: "Décision", short: "D", color: "#7C3AED" },
  INFORMATION: { label: "Information", short: "I", color: "#64748B" },
  RISK: { label: "Risque", short: "R", color: "#E5484D" },
} as const;
export type OpType = keyof typeof OP_TYPES;

export const OP_STATUS = {
  OPEN: { label: "Ouvert", color: "#F59E0B" },
  IN_PROGRESS: { label: "En cours", color: "#3434E8" },
  CLOSED: { label: "Clôturé", color: "#10B981" },
  CANCELLED: { label: "Annulé", color: "#9394a6" },
} as const;
export type OpStatus = keyof typeof OP_STATUS;

export const OP_PRIORITY = {
  HIGH: { label: "Haute", color: "#E5484D" },
  MEDIUM: { label: "Moyenne", color: "#F59E0B" },
  LOW: { label: "Basse", color: "#9394a6" },
} as const;
export type OpPriority = keyof typeof OP_PRIORITY;

export interface OpenPointDTO {
  id: string;
  num: number;
  type: OpType;
  title: string;
  description: string;
  raisedBy: string;
  ownerId: string | null;
  /** Responsable en texte libre, utilisé quand ownerId est vide. */
  ownerName: string;
  taskId: string | null;
  priority: OpPriority;
  status: OpStatus;
  dueDate: string | null;
  response: string;
  closedAt: string | null;
  createdAt: string;
  updatedAt: string;
  createdByName: string | null;
}

export const opRef = (num: number) => `PO-${String(num).padStart(3, "0")}`;
export const isActive = (p: Pick<OpenPointDTO, "status">) => p.status === "OPEN" || p.status === "IN_PROGRESS";
/** En retard : encore actif et échéance dépassée (date du jour exclue). */
export const isOverdue = (p: Pick<OpenPointDTO, "status" | "dueDate">, today = new Date().toISOString().slice(0, 10)) =>
  isActive(p) && !!p.dueDate && p.dueDate < today;
/** Âge en jours depuis l'ouverture (ou jusqu'à la clôture). */
export const ageDays = (p: Pick<OpenPointDTO, "createdAt" | "closedAt">, now = Date.now()) =>
  Math.max(0, Math.floor(((p.closedAt ? Date.parse(p.closedAt) : now) - Date.parse(p.createdAt)) / 86_400_000));
