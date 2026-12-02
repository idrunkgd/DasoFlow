/**
 * Données initiales : organisation Dasolabs, calendrier belge, administrateur, ressources
 * et projet de démonstration « Développement d'une cellule robotisée ».
 *
 *   pnpm db:seed               (idempotent : ne recrée pas ce qui existe)
 *   SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD pour choisir l'administrateur.
 */
import "./env";
import { and, eq } from "drizzle-orm";
import { belgianCalendar } from "@dasoflow/engine";
import { db, pool, schema } from "../src/db";
import { hashPassword } from "../src/server/auth";
import { createProject } from "../src/server/project-service";
import { commitOps } from "../src/server/project-store";
import { newId, type Op } from "../src/lib/ops";

const D = 480;

async function main() {
  const adminEmail = (process.env.SEED_ADMIN_EMAIL ?? "admin@dasolabs.be").toLowerCase();
  const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? "DasoFlow2026";

  let [org] = await db.select().from(schema.organizations).where(eq(schema.organizations.slug, "dasolabs"));
  if (!org) [org] = await db.insert(schema.organizations).values({ name: "Dasolabs", slug: "dasolabs" }).returning();
  const orgId = org!.id;

  // Calendrier belge par défaut (fériés légaux 2025–2032).
  let [cal] = await db.select().from(schema.calendars).where(and(eq(schema.calendars.orgId, orgId), eq(schema.calendars.isDefault, true)));
  if (!cal) {
    const be = belgianCalendar("be", 2025, 2032);
    [cal] = await db
      .insert(schema.calendars)
      .values({ orgId, name: be.name, week: be.week as [number, number][][], isDefault: true, minutesPerDay: 480, minutesPerWeek: 2400, daysPerMonth: 20 })
      .returning();
    await db.insert(schema.calendarExceptions).values(be.exceptions.map((e) => ({ calendarId: cal!.id, name: e.name ?? "", start: e.start, end: e.end, working: false })));
    // Calendrier 24/7 pour les équipements.
    await db.insert(schema.calendars).values({
      orgId,
      name: "Continu 24/7",
      week: Array.from({ length: 7 }, () => [[0, 1440]]) as [number, number][][],
      minutesPerDay: 480,
    });
  }

  let [admin] = await db.select().from(schema.users).where(eq(schema.users.email, adminEmail));
  if (!admin) {
    [admin] = await db
      .insert(schema.users)
      .values({ orgId, email: adminEmail, name: "Administrateur Dasolabs", passwordHash: await hashPassword(adminPassword), role: "ADMIN" })
      .returning();
    console.log(`✔ Administrateur créé : ${adminEmail} / ${adminPassword}  → changez ce mot de passe après la première connexion.`);
  }

  const [existing] = await db.select().from(schema.projects).where(and(eq(schema.projects.orgId, orgId), eq(schema.projects.code, "DEMO-ROB")));
  if (existing) {
    console.log("✔ Projet de démonstration déjà présent.");
    return;
  }

  // Ressources
  const resDefs = [
    { name: "Sophie Lambert", initials: "SL", jobTitle: "Ingénieure mécanique", department: "Mécanique", costPerHour: "85", color: "#0EA5E9", skills: ["SolidWorks", "Conception"] },
    { name: "Thomas Dubois", initials: "TD", jobTitle: "Automaticien PLC", department: "Automation", costPerHour: "90", color: "#3434E8", skills: ["Siemens TIA", "WinCC"] },
    { name: "Élise Martin", initials: "EM", jobTitle: "Automaticienne HMI", department: "Automation", costPerHour: "85", color: "#6366F1", skills: ["HMI", "SCADA"] },
    { name: "Julie Peeters", initials: "JP", jobTitle: "Roboticienne", department: "Robotique", costPerHour: "95", color: "#8B5CF6", skills: ["ABB RobotStudio", "Simulation"] },
    { name: "Marc Janssens", initials: "MJ", jobTitle: "Ingénieur Safety", department: "Safety", costPerHour: "100", color: "#EF4444", skills: ["ISO 13849", "PILZ"] },
    { name: "Nicolas Leroy", initials: "NL", jobTitle: "Technicien mise en service", department: "Terrain", costPerHour: "75", color: "#10B981", skills: ["Mise en service"] },
    { name: "Chef de projet Dasolabs", initials: "CP", jobTitle: "Chef de projet", department: "PMO", costPerHour: "110", color: "#202037", skills: ["PMP"] },
  ];
  const res = await db.insert(schema.resources).values(resDefs.map((r) => ({ ...r, orgId, type: "WORK" as const }))).returning();
  const [atelier] = await db
    .insert(schema.resources)
    .values({ orgId, name: "Atelier d'usinage partenaire", initials: "AU", type: "CONTRACTOR", jobTitle: "Sous-traitant", costPerHour: "65", color: "#F59E0B" })
    .returning();
  const R = Object.fromEntries(res.map((r) => [r.initials, r.id])) as Record<string, string>;
  R.AU = atelier!.id;

  // Congés de Marc : calendrier personnel basé sur le calendrier belge.
  const [marcCal] = await db.insert(schema.calendars).values({ orgId, name: "Marc Janssens", baseId: cal!.id, week: null }).returning();
  await db.insert(schema.calendarExceptions).values({ calendarId: marcCal!.id, name: "Congés", start: "2026-12-21", end: "2027-01-01", working: false });
  await db.update(schema.resources).set({ calendarId: marcCal!.id }).where(eq(schema.resources.id, R.MJ!));

  const [client] = await db.insert(schema.clients).values({ orgId, name: "Client industriel (démo)" }).returning();

  const project = await createProject({
    orgId,
    userId: admin!.id,
    code: "DEMO-ROB",
    name: "Développement d'une cellule robotisée",
    description: "Projet de démonstration : conception, intégration et mise en service d'une cellule robotisée de palettisation.",
    clientId: client!.id,
    startDate: "2026-09-07T08:00",
    color: "#3434E8",
    budget: 450000,
    purchaseBudget: 185000,
  });

  await db.insert(schema.labels).values([
    { projectId: project.id, name: "Client", color: "#0EA5E9" },
    { projectId: project.id, name: "Sous-traitance", color: "#F59E0B" },
    { projectId: project.id, name: "Revue", color: "#8B5CF6" },
  ]);

  // ---- Structure WBS ----
  const ops: Op[] = [];
  const ids = new Map<string, string>();
  let order = 0;
  const T = (key: string, name: string, parent: string | null, fields: Record<string, unknown> = {}) => {
    const id = newId();
    ids.set(key, id);
    ops.push({ op: "task.create", task: { id, parentId: parent ? ids.get(parent)! : null, order: ++order, name, durationEstimated: false, ...fields } });
  };
  const L = (pred: string, succ: string, type: "FS" | "SS" | "FF" | "SF" = "FS", lagDays = 0) =>
    ops.push({ op: "dep.create", dep: { id: newId(), predecessorId: ids.get(pred)!, successorId: ids.get(succ)!, type, lagMin: lagDays * D } });
  const A = (task: string, res: string, units = 1) => ops.push({ op: "assign.set", taskId: ids.get(task)!, resourceId: R[res]!, units });

  T("1", "Études", null);
  T("1.1", "Analyse fonctionnelle", "1", { durationMin: 5 * D, percentComplete: 100 });
  T("1.2", "Analyse de risques projet", "1", { durationMin: 4 * D, percentComplete: 100 });
  T("1.3", "Architecture technique", "1", { durationMin: 6 * D, percentComplete: 100 });
  T("1.4", "Revue de conception validée", "1", { isMilestone: true, durationMin: 0, percentComplete: 100 });
  T("2", "Mécanique", null);
  T("2.1", "Conception mécanique", "2", { durationMin: 15 * D, percentComplete: 80 });
  T("2.2", "Fabrication", "2", { durationMin: 20 * D, type: "FIXED_DURATION", percentComplete: 25 });
  T("2.3", "Assemblage mécanique", "2", { durationMin: 8 * D });
  T("3", "Automation", null);
  T("3.1", "Architecture PLC", "3", { durationMin: 5 * D, percentComplete: 100 });
  T("3.2", "Développement PLC / HMI", "3", { durationMin: 24 * D, type: "FIXED_WORK", effortDriven: true, percentComplete: 40 });
  T("3.3", "Tests I/O", "3", { durationMin: 5 * D });
  T("4", "Robotique", null);
  T("4.1", "Simulation de la cellule", "4", { durationMin: 10 * D, percentComplete: 60 });
  T("4.2", "Programmation robot", "4", { durationMin: 15 * D });
  T("4.3", "Optimisation des trajectoires", "4", { durationMin: 5 * D });
  T("5", "Safety", null);
  T("5.1", "Analyse de risques machine", "5", { durationMin: 5 * D, percentComplete: 100 });
  T("5.2", "Développement Safety", "5", { durationMin: 10 * D, percentComplete: 20 });
  T("5.3", "Validation Safety", "5", { durationMin: 5 * D });
  T("6", "Intégration", null);
  T("6.1", "Assemblage final", "6", { durationMin: 5 * D });
  T("6.2", "Tests fonctionnels", "6", { durationMin: 8 * D });
  T("6.3", "FAT", "6", { durationMin: 3 * D });
  T("6.4", "FAT validée", "6", { isMilestone: true, durationMin: 0 });
  T("7", "Installation", null);
  T("7.1", "Déménagement de la cellule", "7", { durationMin: 3 * D });
  T("7.2", "Installation sur site", "7", { durationMin: 8 * D });
  T("7.3", "Mise en service", "7", { durationMin: 10 * D });
  T("7.4", "SAT", "7", { durationMin: 3 * D, deadline: "2027-05-28T17:00" });
  T("7.5", "SAT validée", "7", { isMilestone: true, durationMin: 0 });
  T("8", "Livraison", null);
  T("8.1", "Documentation", "8", { durationMin: 10 * D });
  T("8.2", "Formation des opérateurs", "8", { durationMin: 3 * D });
  T("8.3", "Handover client", "8", { isMilestone: true, durationMin: 0 });

  L("1.1", "1.2");
  L("1.2", "1.3", "SS", 2);
  L("1.3", "1.4");
  L("1.4", "2.1");
  L("2.1", "2.2");
  L("2.2", "2.3");
  L("1.4", "3.1");
  L("3.1", "3.2");
  L("2.3", "3.3");
  L("3.2", "3.3");
  L("1.4", "4.1");
  L("4.1", "4.2");
  L("4.2", "4.3");
  L("1.2", "5.1");
  L("5.1", "5.2");
  L("3.1", "5.2");
  L("5.2", "5.3");
  L("3.3", "5.3");
  L("2.3", "6.1");
  L("4.2", "6.1");
  L("6.1", "6.2");
  L("3.3", "6.2");
  L("4.3", "6.2", "FF");
  L("6.2", "6.3");
  L("5.3", "6.3");
  L("6.3", "6.4");
  L("6.4", "7.1", "FS", 5);
  L("7.1", "7.2");
  L("7.2", "7.3");
  L("7.3", "7.4");
  L("7.4", "7.5");
  L("7.2", "8.1", "SS", 2);
  L("7.4", "8.2");
  L("8.1", "8.3");
  L("8.2", "8.3");
  L("7.5", "8.3");

  A("1.1", "CP");
  A("1.1", "TD", 0.5);
  A("1.2", "CP");
  A("1.3", "TD");
  A("2.1", "SL");
  A("2.2", "AU");
  A("2.3", "SL");
  A("2.3", "NL");
  A("3.1", "TD");
  A("3.2", "TD"); // affectation initiale : 24 j → 192 h
  A("3.2", "EM"); // travail fixe piloté par l'effort : 192 h réparties → 12 j
  A("3.3", "TD");
  A("3.3", "NL");
  A("4.1", "JP");
  A("4.2", "JP");
  A("4.3", "JP");
  A("5.1", "MJ");
  A("5.2", "MJ");
  A("5.3", "MJ");
  A("6.1", "NL");
  A("6.2", "TD");
  A("6.2", "JP", 0.5);
  A("6.3", "CP");
  A("6.3", "TD");
  A("7.2", "NL");
  A("7.3", "TD");
  A("7.3", "NL");
  A("7.4", "CP");
  A("8.1", "EM", 0.5);
  A("8.2", "NL");

  let r = await commitOps({ projectId: project.id, userId: admin!.id, orgId, ops });

  // Statuts de suivi cohérents avec l'avancement (le statut ne modifie jamais les dates).
  const statuses = await db.select().from(schema.workflowStatuses).where(eq(schema.workflowStatuses.projectId, project.id));
  const st = (c: string) => statuses.find((x) => x.category === c)!.id;
  const statusOps: Op[] = r.snapshot.tasks
    .filter((t) => !t.isSummary)
    .map((t) => ({
      op: "task.update" as const,
      id: t.id,
      patch: { statusId: t.percentComplete >= 100 ? st("DONE") : t.id === ids.get("2.2") ? st("WAITING") : t.percentComplete > 0 ? st("IN_PROGRESS") : st("TODO") },
    }));
  statusOps.push({ op: "task.update", id: ids.get("2.2")!, patch: { blockers: "Pièces usinées en attente chez le sous-traitant (relance hebdomadaire)." } });
  const labels = await db.select().from(schema.labels).where(eq(schema.labels.projectId, project.id));
  const lab = (n: string) => labels.find((l) => l.name === n)!.id;
  statusOps.push(
    { op: "label.set", taskId: ids.get("2.2")!, labelIds: [lab("Sous-traitance")] },
    { op: "label.set", taskId: ids.get("1.4")!, labelIds: [lab("Revue"), lab("Client")] },
    { op: "label.set", taskId: ids.get("6.3")!, labelIds: [lab("Client")] },
    { op: "label.set", taskId: ids.get("7.4")!, labelIds: [lab("Client")] },
  );
  r = await commitOps({ projectId: project.id, userId: admin!.id, orgId, ops: statusOps });

  // Achats matériel rattachés aux tâches (dates alignées sur le planning calculé).
  const startOf = (k: string, shiftDays = 0) => {
    const s0 = r.snapshot.tasks.find((t) => t.id === ids.get(k))?.start;
    if (!s0) return null;
    const d = new Date(`${s0.slice(0, 10)}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + shiftDays);
    return d.toISOString().slice(0, 10);
  };
  const P = (k: string | null, name: string, amount: number, supplier: string, reference: string, status: "PLANNED" | "ORDERED" | "RECEIVED" | "INVOICED", shift = 0) =>
    ({ op: "purchase.create" as const, purchase: { id: newId(), taskId: k ? ids.get(k)! : null, name, amount, supplier, reference, status, date: startOf(k ?? "1.1", shift) } });
  r = await commitOps({
    projectId: project.id,
    userId: admin!.id,
    orgId,
    ops: [
      P("2.2", "Bâti mécano-soudé et carters", 18400, "Atelier d'usinage partenaire", "PO-2026-031", "ORDERED"),
      P("2.2", "Pièces usinées (préhenseur)", 7350, "Atelier d'usinage partenaire", "PO-2026-032", "ORDERED", 5),
      P("2.3", "Profilés aluminium et visserie", 3120, "Item Belgium", "PO-2026-040", "PLANNED"),
      P("3.1", "Automate de sécurité et cartes E/S", 9870, "Siemens", "PO-2026-018", "INVOICED"),
      P("3.2", "Écran HMI 15 pouces", 2650, "Siemens", "PO-2026-019", "RECEIVED"),
      P("3.3", "Armoire électrique câblée", 21500, "Electro Tableau SA", "DEV-1184", "ORDERED", 2),
      P("4.1", "Licence RobotStudio", 4800, "ABB", "PO-2026-021", "INVOICED"),
      P("4.2", "Robot ABB IRB 1300 + contrôleur", 46500, "ABB", "PO-2026-025", "ORDERED", -10),
      P("4.2", "Préhenseur pneumatique", 6900, "Schunk", "", "PLANNED", 3),
      P("5.2", "Barrières immatérielles et scrutateur", 8450, "Pilz", "PO-2026-027", "RECEIVED"),
      P("5.3", "Grilles de protection", 5600, "Axelent", "", "PLANNED"),
      P("6.1", "Convoyeurs d'entrée et de sortie", 24800, "Interroll", "DEV-2207", "PLANNED", -15),
      P("6.3", "Frais de transport et levage", 3900, "Transports Lambert", "", "PLANNED"),
    ],
  });

  const tid = (k: string) => ids.get(k)!;
  await db.insert(schema.risks).values([
    {
      projectId: project.id,
      code: "R-01",
      title: "Retard de livraison des pièces usinées",
      description: "Charge élevée de l'atelier partenaire.",
      probability: 3,
      impact: 4,
      ownerId: admin!.id,
      mitigation: "Commande anticipée des pièces longues, point hebdomadaire avec l'atelier.",
      status: "MONITORING",
      reviewDate: "2026-12-15",
    },
    {
      projectId: project.id,
      code: "R-02",
      title: "Temps de cycle robot non atteint",
      probability: 2,
      impact: 5,
      mitigation: "Simulation RobotStudio validée avant programmation.",
      status: "OPEN",
    },
    { projectId: project.id, code: "R-03", title: "Indisponibilité du site client pour l'installation", probability: 2, impact: 3, status: "OPEN" },
  ]);
  const risks = await db.select().from(schema.risks).where(eq(schema.risks.projectId, project.id));
  await db.insert(schema.riskTasks).values([
    { riskId: risks.find((x) => x.code === "R-01")!.id, taskId: tid("2.2") },
    { riskId: risks.find((x) => x.code === "R-02")!.id, taskId: tid("4.2") },
    { riskId: risks.find((x) => x.code === "R-03")!.id, taskId: tid("7.2") },
  ]);

  console.log(`✔ Projet de démonstration créé : ${r.snapshot.tasks.length} tâches, fin prévue ${r.snapshot.projectFinish}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
