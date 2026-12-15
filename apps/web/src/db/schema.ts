/**
 * DasoFlow — modèle de données unique partagé par toutes les vues (Drizzle ORM / PostgreSQL).
 *
 * Conventions :
 *  - Identifiants : UUID immuables. Task.num : numéro lisible immuable par projet (syntaxe 12FS+3j).
 *  - Dates de planification : `timestamp without time zone` en mode chaîne, contenant l'heure
 *    murale du projet (voir packages/engine/src/time.ts). Aucune conversion de fuseau.
 *  - Dates d'audit (createdAt…) : `timestamptz`.
 *  - Durées, travail, décalages : minutes entières.
 *  - Positions du Mind Map séparées des données métier (mindmap_nodes).
 */
import { relations, sql } from "drizzle-orm";
import {
  boolean,
  date,
  foreignKey,
  doublePrecision,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export const roleEnum = pgEnum("role", ["ADMIN", "PM", "TEAM_LEADER", "COLLABORATOR", "VIEWER", "EXTERNAL"]);
export const projectStatusEnum = pgEnum("project_status", ["DRAFT", "ACTIVE", "ON_HOLD", "COMPLETED", "CANCELLED"]);
export const schedulingModeEnum = pgEnum("scheduling_mode", ["AUTO", "MANUAL", "UNSCHEDULED"]);
export const taskTypeEnum = pgEnum("task_type", ["FIXED_UNITS", "FIXED_WORK", "FIXED_DURATION"]);
export const constraintTypeEnum = pgEnum("constraint_type", ["ASAP", "ALAP", "MSO", "MFO", "SNET", "SNLT", "FNET", "FNLT"]);
export const dependencyTypeEnum = pgEnum("dependency_type", ["FS", "SS", "FF", "SF"]);
export const statusCategoryEnum = pgEnum("status_category", ["TODO", "IN_PROGRESS", "WAITING", "BLOCKED", "REVIEW", "DONE", "CANCELLED"]);
export const resourceTypeEnum = pgEnum("resource_type", ["WORK", "MATERIAL", "EQUIPMENT", "CONTRACTOR"]);
export const riskStatusEnum = pgEnum("risk_status", ["OPEN", "MONITORING", "MITIGATED", "CLOSED"]);
export const purchaseStatusEnum = pgEnum("purchase_status", ["PLANNED", "ORDERED", "RECEIVED", "INVOICED", "CANCELLED"]);

const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
/** Date murale du projet, renvoyée sous forme "YYYY-MM-DD HH:MM:SS". */
const wall = (name: string) => timestamp(name, { mode: "string", withTimezone: false });

export const organizations = pgTable("organizations", {
  id: id(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  createdAt: createdAt(),
});

export const clients = pgTable(
  "clients",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
  },
  (t) => [uniqueIndex("clients_org_name").on(t.orgId, t.name)],
);

export const users = pgTable("users", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  passwordHash: text("password_hash").notNull(),
  role: roleEnum("role").notNull().default("COLLABORATOR"),
  locale: text("locale").notNull().default("fr"),
  avatarUrl: text("avatar_url"),
  active: boolean("active").notNull().default(true),
  /** Clients externes : client auquel l'utilisateur est rattaché (isolation). */
  clientId: uuid("client_id").references(() => clients.id),
  createdAt: createdAt(),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
});

export const sessions = pgTable(
  "sessions",
  {
    /** SHA-256 du jeton du cookie : le jeton brut n'est jamais stocké. */
    id: text("id").primaryKey(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
    ip: text("ip"),
    userAgent: text("user_agent"),
  },
  (t) => [index("sessions_user").on(t.userId)],
);

export const calendars = pgTable(
  "calendars",
  {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  /** null = calendrier global de l'organisation. */
  projectId: uuid("project_id"),
  name: text("name").notNull(),
  baseId: uuid("base_id"),
  /** 7 jours (dimanche → samedi) d'intervalles [début, fin] en minutes depuis minuit ; null = hérite. */
  week: jsonb("week").$type<[number, number][][] | null>(),
  minutesPerDay: integer("minutes_per_day").notNull().default(480),
  minutesPerWeek: integer("minutes_per_week").notNull().default(2400),
  daysPerMonth: integer("days_per_month").notNull().default(20),
  isDefault: boolean("is_default").notNull().default(false),
});

export const calendarExceptions = pgTable(
  "calendar_exceptions",
  {
    id: id(),
    calendarId: uuid("calendar_id").notNull().references(() => calendars.id, { onDelete: "cascade" }),
    name: text("name").notNull().default(""),
    /** "YYYY-MM-DD" inclus. */
    start: text("start").notNull(),
    end: text("end").notNull(),
    working: boolean("working").notNull().default(false),
    intervals: jsonb("intervals").$type<[number, number][] | null>(),
  },
  (t) => [index("calendar_exceptions_cal").on(t.calendarId)],
);

export const projects = pgTable(
  "projects",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    code: text("code").notNull(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    clientId: uuid("client_id").references(() => clients.id),
    managerId: uuid("manager_id").references(() => users.id),
    startDate: wall("start_date").notNull(),
    statusDate: wall("status_date"),
    priority: integer("priority").notNull().default(500),
    status: projectStatusEnum("status").notNull().default("ACTIVE"),
    calendarId: uuid("calendar_id").notNull().references(() => calendars.id),
    color: text("color").notNull().default("#3434E8"),
    budget: numeric("budget", { precision: 14, scale: 2 }),
    /** Budget initial des achats (commandes matériel), comparé aux achats saisis. */
    purchaseBudget: numeric("purchase_budget", { precision: 14, scale: 2 }),
    /** Noms des niveaux du WBS et niveau des « tâches » (cartes du Kanban). Nul = valeurs par défaut. */
    structure: jsonb("structure").$type<{ levels: string[]; taskLevel: number } | null>(),
    currency: text("currency").notNull().default("EUR"),
    /** Image de couverture (carte dans la liste des projets) : type MIME, nul = pas d'image ; version pour le cache. */
    coverMime: text("cover_mime"),
    coverVersion: integer("cover_version").notNull().default(0),
    archived: boolean("archived").notNull().default(false),
    isTemplate: boolean("is_template").notNull().default(false),
    /** Prochain numéro immuable de tâche. */
    nextTaskNum: integer("next_task_num").notNull().default(1),
    /** Incrémenté à chaque modification (synchronisation entre utilisateurs). */
    version: integer("version").notNull().default(0),
    scheduleMeta: jsonb("schedule_meta").$type<Record<string, unknown> | null>(),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("projects_org_code").on(t.orgId, t.code), index("projects_org_archived").on(t.orgId, t.archived)],
);

export const projectMembers = pgTable(
  "project_members",
  {
    projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    role: roleEnum("role").notNull().default("COLLABORATOR"),
  },
  (t) => [primaryKey({ columns: [t.projectId, t.userId] })],
);

export const projectFavorites = pgTable(
  "project_favorites",
  {
    projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.projectId, t.userId] })],
);

export const workflowStatuses = pgTable(
  "workflow_statuses",
  {
    id: id(),
    projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    category: statusCategoryEnum("category").notNull(),
    color: text("color").notNull(),
    order: integer("order").notNull(),
  },
  (t) => [index("workflow_statuses_project").on(t.projectId)],
);

export const tasks = pgTable(
  "tasks",
  {
    id: id(),
    projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    num: integer("num").notNull(),
    parentId: uuid("parent_id"),
    order: doublePrecision("order").notNull(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    notes: text("notes").notNull().default(""),
    mode: schedulingModeEnum("mode").notNull().default("AUTO"),
    type: taskTypeEnum("type").notNull().default("FIXED_UNITS"),
    effortDriven: boolean("effort_driven").notNull().default(false),
    isMilestone: boolean("is_milestone").notNull().default(false),
    durationMin: integer("duration_min").notNull().default(480),
    durationEstimated: boolean("duration_estimated").notNull().default(true),
    workMin: integer("work_min").notNull().default(0),
    constraintType: constraintTypeEnum("constraint_type").notNull().default("ASAP"),
    constraintDate: wall("constraint_date"),
    deadline: wall("deadline"),
    calendarId: uuid("calendar_id"),
    manualStart: wall("manual_start"),
    manualFinish: wall("manual_finish"),
    actualStart: wall("actual_start"),
    actualFinish: wall("actual_finish"),
    percentComplete: doublePrecision("percent_complete").notNull().default(0),
    statusId: uuid("status_id").references(() => workflowStatuses.id, { onDelete: "set null" }),
    priority: integer("priority").notNull().default(500),
    fixedCost: numeric("fixed_cost", { precision: 14, scale: 2 }).notNull().default("0"),
    actualCost: numeric("actual_cost", { precision: 14, scale: 2 }),
    blockers: text("blockers").notNull().default(""),
    // --- Valeurs calculées par le moteur (cache lecture / tableaux de bord) ---
    wbs: text("wbs").notNull().default(""),
    start: wall("start"),
    finish: wall("finish"),
    lateStart: wall("late_start"),
    lateFinish: wall("late_finish"),
    totalSlackMin: integer("total_slack_min"),
    freeSlackMin: integer("free_slack_min"),
    critical: boolean("critical").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("tasks_project_num").on(t.projectId, t.num),
    index("tasks_project_parent").on(t.projectId, t.parentId),
    foreignKey({ columns: [t.parentId], foreignColumns: [t.id], name: "tasks_parent_fk" }).onDelete("cascade"),
  ],
);

/** Présentation du Mind Map (repli, couleur, icône, position manuelle), séparée des données métier. */
export const mindmapNodes = pgTable(
  "mindmap_nodes",
  {
    taskId: uuid("task_id").primaryKey().references(() => tasks.id, { onDelete: "cascade" }),
    projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    collapsed: boolean("collapsed").notNull().default(false),
    color: text("color"),
    icon: text("icon"),
    x: doublePrecision("x"),
    y: doublePrecision("y"),
  },
  (t) => [index("mindmap_nodes_project").on(t.projectId)],
);

/**
 * Achats (commandes matériel, sous-traitance…) rattachés à une tâche (leur « N+1 » dans le Mind Map)
 * ou directement au projet (task_id nul). Ils n'influencent pas le planning.
 */
export const purchases = pgTable(
  "purchases",
  {
    id: id(),
    projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    taskId: uuid("task_id").references(() => tasks.id, { onDelete: "cascade" }),
    order: doublePrecision("order").notNull().default(0),
    name: text("name").notNull().default(""),
    /** Montant HT dans la devise du projet. */
    amount: numeric("amount", { precision: 14, scale: 2 }).notNull().default("0"),
    /** Date de la dépense (AAAA-MM-JJ). */
    date: date("date", { mode: "string" }),
    reference: text("reference").notNull().default(""),
    supplier: text("supplier").notNull().default(""),
    status: purchaseStatusEnum("status").notNull().default("PLANNED"),
    notes: text("notes").notNull().default(""),
    /** Tranches de facturation : [{ id, label, percent, date, invoiced }]. */
    installments: jsonb("installments").$type<{ id: string; label: string; percent: number; date: string | null; invoiced: boolean }[]>().notNull().default([]),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("purchases_project").on(t.projectId), index("purchases_task").on(t.taskId)],
);

export const taskDependencies = pgTable(
  "task_dependencies",
  {
    id: id(),
    projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    predecessorId: uuid("predecessor_id").notNull().references(() => tasks.id, { onDelete: "cascade" }),
    successorId: uuid("successor_id").notNull().references(() => tasks.id, { onDelete: "cascade" }),
    type: dependencyTypeEnum("type").notNull().default("FS"),
    lagMin: integer("lag_min").notNull().default(0),
  },
  (t) => [uniqueIndex("task_dependencies_pair").on(t.predecessorId, t.successorId), index("task_dependencies_project").on(t.projectId)],
);

export const resources = pgTable("resources", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  initials: text("initials").notNull().default(""),
  type: resourceTypeEnum("type").notNull().default("WORK"),
  photoUrl: text("photo_url"),
  jobTitle: text("job_title").notNull().default(""),
  skills: text("skills").array().notNull().default(sql`'{}'::text[]`),
  department: text("department").notNull().default(""),
  calendarId: uuid("calendar_id").references(() => calendars.id),
  maxUnits: doublePrecision("max_units").notNull().default(1),
  costPerHour: numeric("cost_per_hour", { precision: 10, scale: 2 }),
  costPerDay: numeric("cost_per_day", { precision: 10, scale: 2 }),
  userId: uuid("user_id").unique().references(() => users.id),
  active: boolean("active").notNull().default(true),
  color: text("color").notNull().default("#3434E8"),
});

export const resourceAssignments = pgTable(
  "resource_assignments",
  {
    id: id(),
    taskId: uuid("task_id").notNull().references(() => tasks.id, { onDelete: "cascade" }),
    resourceId: uuid("resource_id").notNull().references(() => resources.id, { onDelete: "cascade" }),
    units: doublePrecision("units").notNull().default(1),
    workMin: integer("work_min").notNull().default(0),
    actualWorkMin: integer("actual_work_min").notNull().default(0),
  },
  (t) => [uniqueIndex("resource_assignments_pair").on(t.taskId, t.resourceId)],
);

export const baselines = pgTable(
  "baselines",
  {
    id: id(),
    projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    /** 0 = baseline principale, 1–10 comme MS Project. */
    index: integer("index").notNull(),
    name: text("name").notNull(),
    createdAt: createdAt(),
    createdById: uuid("created_by_id").references(() => users.id),
  },
  (t) => [uniqueIndex("baselines_project_index").on(t.projectId, t.index)],
);

/** Instantané immuable d'une tâche au moment de l'enregistrement de la baseline. */
export const baselineTasks = pgTable(
  "baseline_tasks",
  {
    id: id(),
    baselineId: uuid("baseline_id").notNull().references(() => baselines.id, { onDelete: "cascade" }),
    taskId: uuid("task_id").notNull().references(() => tasks.id, { onDelete: "cascade" }),
    start: wall("start"),
    finish: wall("finish"),
    durationMin: integer("duration_min").notNull(),
    workMin: integer("work_min").notNull(),
    cost: numeric("cost", { precision: 14, scale: 2 }).notNull(),
    assignments: jsonb("assignments").$type<{ resourceId: string; units: number; workMin: number }[]>().notNull(),
  },
  (t) => [uniqueIndex("baseline_tasks_pair").on(t.baselineId, t.taskId)],
);

export const labels = pgTable(
  "labels",
  {
    id: id(),
    projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    color: text("color").notNull(),
  },
  (t) => [uniqueIndex("labels_project_name").on(t.projectId, t.name)],
);

export const taskLabels = pgTable(
  "task_labels",
  {
    taskId: uuid("task_id").notNull().references(() => tasks.id, { onDelete: "cascade" }),
    labelId: uuid("label_id").notNull().references(() => labels.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.taskId, t.labelId] })],
);

export const checklistItems = pgTable(
  "checklist_items",
  {
    id: id(),
    taskId: uuid("task_id").notNull().references(() => tasks.id, { onDelete: "cascade" }),
    text: text("text").notNull(),
    done: boolean("done").notNull().default(false),
    order: doublePrecision("order").notNull(),
  },
  (t) => [index("checklist_items_task").on(t.taskId)],
);

export const comments = pgTable(
  "comments",
  {
    id: id(),
    projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    taskId: uuid("task_id").references(() => tasks.id, { onDelete: "cascade" }),
    authorId: uuid("author_id").notNull().references(() => users.id),
    body: text("body").notNull(),
    mentions: uuid("mentions").array().notNull().default(sql`'{}'::uuid[]`),
    createdAt: createdAt(),
    editedAt: timestamp("edited_at", { withTimezone: true }),
  },
  (t) => [index("comments_task").on(t.taskId)],
);

export const attachments = pgTable("attachments", {
  id: id(),
  projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  taskId: uuid("task_id").references(() => tasks.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  mime: text("mime").notNull(),
  size: integer("size").notNull(),
  storagePath: text("storage_path").notNull(),
  uploadedById: uuid("uploaded_by_id").notNull().references(() => users.id),
  createdAt: createdAt(),
});

export const risks = pgTable("risks", {
  id: id(),
  projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  code: text("code").notNull(),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  /** 1 (rare) → 5 (quasi certain) */
  probability: integer("probability").notNull(),
  /** 1 (négligeable) → 5 (critique) */
  impact: integer("impact").notNull(),
  ownerId: uuid("owner_id").references(() => users.id),
  mitigation: text("mitigation").notNull().default(""),
  reviewDate: text("review_date"),
  status: riskStatusEnum("status").notNull().default("OPEN"),
  createdAt: createdAt(),
});

/**
 * Registre des points ouverts (RIDA) : questions, actions, décisions, informations et risques suivis en réunion.
 * Numérotation par projet (PO-001…), responsable = ressource du projet, lien facultatif vers une tâche.
 */
export const openPoints = pgTable(
  "open_points",
  {
    id: id(),
    projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    num: integer("num").notNull(),
    /** QUESTION | ACTION | DECISION | INFORMATION | RISK */
    type: text("type").notNull().default("QUESTION"),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    /** Personne qui a soulevé le point (texte libre : peut être un interlocuteur client). */
    raisedBy: text("raised_by").notNull().default(""),
    ownerId: uuid("owner_id").references(() => resources.id, { onDelete: "set null" }),
    /** Responsable en texte libre (personne hors ressources du projet : client, fournisseur…). */
    ownerName: text("owner_name").notNull().default(""),
    taskId: uuid("task_id").references(() => tasks.id, { onDelete: "set null" }),
    /** HIGH | MEDIUM | LOW */
    priority: text("priority").notNull().default("MEDIUM"),
    /** OPEN | IN_PROGRESS | CLOSED | CANCELLED */
    status: text("status").notNull().default("OPEN"),
    dueDate: text("due_date"),
    /** Réponse, décision prise ou suite donnée. */
    response: text("response").notNull().default(""),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    createdById: uuid("created_by_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("open_points_project_num").on(t.projectId, t.num)],
);

export const riskTasks = pgTable(
  "risk_tasks",
  {
    riskId: uuid("risk_id").notNull().references(() => risks.id, { onDelete: "cascade" }),
    taskId: uuid("task_id").notNull().references(() => tasks.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.riskId, t.taskId] })],
);

export const activityLogs = pgTable(
  "activity_logs",
  {
    id: id(),
    orgId: uuid("org_id").notNull(),
    projectId: uuid("project_id"),
    userId: uuid("user_id").references(() => users.id),
    entity: text("entity").notNull(),
    entityId: text("entity_id").notNull(),
    action: text("action").notNull(),
    diff: jsonb("diff"),
    createdAt: createdAt(),
  },
  (t) => [index("activity_logs_project").on(t.projectId, t.createdAt), index("activity_logs_entity").on(t.entity, t.entityId)],
);

export const notifications = pgTable(
  "notifications",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull().default(""),
    link: text("link"),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("notifications_user").on(t.userId, t.readAt)],
);

export const userPreferences = pgTable(
  "user_preferences",
  {
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    value: jsonb("value").notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.key] })],
);

export const viewConfigurations = pgTable(
  "view_configurations",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "cascade" }),
    /** "gantt", "list", "kanban", "mindmap"… */
    view: text("view").notNull(),
    name: text("name").notNull(),
    config: jsonb("config").notNull(),
    isDefault: boolean("is_default").notNull().default(false),
  },
  (t) => [index("view_configurations_lookup").on(t.userId, t.projectId, t.view)],
);

export const projectsRelations = relations(projects, ({ many, one }) => ({
  tasks: many(tasks),
  client: one(clients, { fields: [projects.clientId], references: [clients.id] }),
  manager: one(users, { fields: [projects.managerId], references: [users.id] }),
}));
export const tasksRelations = relations(tasks, ({ one }) => ({
  project: one(projects, { fields: [tasks.projectId], references: [projects.id] }),
}));
