import "server-only";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { COLLABORATOR_FIELDS, type Role } from "@/lib/model";
import type { Op } from "@/lib/ops";
import { AuthError, type SessionUser } from "./auth";

export type Capability = "read" | "track" | "plan" | "manage";

/**
 * Groupes de comptes (organisation) :
 *  - ADMIN (« Administrateur ») : tous les projets en gestion complète, comptes, pool de ressources, calendriers.
 *  - PM (« Utilisateur ») : voit tous les projets de l'organisation et y travaille (planning, Mind Map, achats) ;
 *    gestion complète (paramètres, budget, membres) sur les projets dont il est chef de projet.
 *  Une affectation explicite dans les membres d'un projet prime (ex. Lecteur pour restreindre).
 *  Les autres rôles (Team Leader, Collaborateur, Lecteur, Client externe) restent disponibles en mode avancé.
 *
 * Matrice des rôles (vérifiée côté serveur pour chaque requête) :
 *  - read   : consulter le projet                         → tous les membres
 *  - track  : suivi opérationnel (statut, avancement, réel, checklist, commentaires) → collaborateur et +
 *  - plan   : structure, planning, dépendances, affectations → Team Leader, PM, Admin
 *  - manage : paramètres, membres, baselines, archivage      → PM, Admin
 */
const CAPS: Record<Role, Capability[]> = {
  ADMIN: ["read", "track", "plan", "manage"],
  PM: ["read", "track", "plan", "manage"],
  TEAM_LEADER: ["read", "track", "plan"],
  COLLABORATOR: ["read", "track"],
  VIEWER: ["read"],
  EXTERNAL: ["read"],
};

export interface ProjectAccess {
  role: Role;
  can: (c: Capability) => boolean;
}

export async function projectAccess(user: SessionUser, projectId: string): Promise<ProjectAccess> {
  const [p] = await db
    .select({ orgId: schema.projects.orgId, clientId: schema.projects.clientId, managerId: schema.projects.managerId })
    .from(schema.projects)
    .where(eq(schema.projects.id, projectId))
    .limit(1);
  if (!p || p.orgId !== user.orgId) throw new AuthError(403, "Projet inaccessible");
  let role: Role | null = null;
  if (user.role === "ADMIN") role = "ADMIN";
  else if (p.managerId === user.id) role = "PM";
  else {
    const [m] = await db
      .select({ role: schema.projectMembers.role })
      .from(schema.projectMembers)
      .where(and(eq(schema.projectMembers.projectId, projectId), eq(schema.projectMembers.userId, user.id)))
      .limit(1);
    role = m?.role ?? null;
    // Groupe « Utilisateur » : accès de travail à tous les projets de l'organisation.
    if (!role && user.role === "PM") role = "TEAM_LEADER";
  }
  // Isolation des clients externes : uniquement les projets de leur client, en lecture.
  if (user.role === "EXTERNAL") {
    if (!role || !user.clientId || user.clientId !== p.clientId) throw new AuthError(403, "Projet inaccessible");
    role = "EXTERNAL";
  }
  if (!role) throw new AuthError(403, "Vous n'êtes pas membre de ce projet");
  const caps = CAPS[role];
  return { role, can: (c) => caps.includes(c) };
}

export function requireCap(access: ProjectAccess, cap: Capability) {
  if (!access.can(cap)) throw new AuthError(403, "Droits insuffisants pour cette action");
}

/** Vérifie chaque opération selon les droits du rôle. */
export function authorizeOps(access: ProjectAccess, ops: Op[]) {
  if (access.can("plan")) return;
  if (!access.can("track")) throw new AuthError(403, "Lecture seule");
  for (const op of ops) {
    if (op.op === "task.update" && Object.keys(op.patch).every((k) => (COLLABORATOR_FIELDS as string[]).includes(k))) continue;
    if (op.op === "mindmap.update" && Object.keys(op.patch).every((k) => k === "collapsed")) continue;
    // Checklist : suivi opérationnel (cocher, ajouter les points de contrôle).
    if (op.op === "check.create" || op.op === "check.update" || op.op === "check.delete") continue;
    throw new AuthError(403, "Votre rôle permet uniquement le suivi (statut, avancement, dates réelles)");
  }
}
