# Architecture de DasoFlow

## Vue d'ensemble

```
dasoflow/
├── packages/engine/          Moteur de planification (TS pur, sans dépendance) — voir SCHEDULING_ENGINE.md
├── apps/web/                 Application Next.js 15 (App Router, React 19)
│   ├── src/db/               Schéma Drizzle (PostgreSQL) + connexion
│   ├── drizzle/              Migrations SQL versionnées
│   ├── src/lib/              Code partagé client/serveur : modèle, opérations, pont moteur, import/export
│   ├── src/server/           Code serveur uniquement : auth, permissions, persistance, requêtes
│   ├── src/app/              Pages (App Router) et routes API
│   ├── src/components/       Mind Map, Gantt, vues, shell
│   ├── scripts/              migrate.ts, seed.ts (regroupés en dist/*.mjs pour l'image Docker)
│   ├── test/                 Tests unitaires (opérations, annuler/rétablir, import/export)
│   └── e2e/                  Tests de bout en bout Playwright
├── docker/                   Caddyfile (HTTPS), entrypoint
├── scripts/                  backup.sh, restore.sh
├── Dockerfile, docker-compose.yml, .env.example
```

## Choix techniques

| Domaine | Choix | Raison |
|---|---|---|
| Framework | Next.js 15, React 19, TypeScript strict | demandé ; rendu serveur des listes, API dans le même déploiement |
| Base | PostgreSQL 16 | demandé |
| ORM | **Drizzle ORM** + drizzle-kit | *Écart validé avec Gérald le 29/11/2026* : Prisma télécharge ses moteurs natifs depuis `binaries.prisma.sh`, inaccessible dans l'environnement de développement de Claude. Drizzle est 100 % TypeScript, produit des migrations SQL lisibles et a permis de tester l'application de bout en bout sur une vraie base. |
| UI | Tailwind CSS v4, composants maison façon shadcn/ui (Radix UI), Lucide | densité, contrôle du style, tokens de marque |
| Mind Map | React Flow (@xyflow/react 12) + ELK.js | disposition automatique horizontale (layered), verticale, radiale |
| Gantt | **Composant développé** (SVG + TanStack Virtual) | pas de licence commerciale ; contrôle total sur l'édition et le moteur |
| Tableaux | grille éditable maison (virtualisée) | édition type tableur, colonnes réordonnables/redimensionnables |
| État client | Zustand | store unique partagé par toutes les vues |
| Auth | Sessions en base (jeton aléatoire 256 bits, SHA‑256 stocké), bcrypt (coût 12) | pas de dépendance SaaS, révocation simple |
| Temps réel | Server‑Sent Events + bus en mémoire | un seul processus sur le VPS ; voir « Évolutions » |
| Reverse proxy | Caddy 2 | HTTPS Let's Encrypt automatique |

## Modèle de données

Tables (voir `apps/web/src/db/schema.ts`) : organizations, users, sessions, clients, projects, project_members, project_favorites, workflow_statuses, tasks, mindmap_nodes, purchases, task_dependencies, resources, resource_assignments, calendars, calendar_exceptions, baselines, baseline_tasks, labels, task_labels, checklist_items, comments, attachments, risks, risk_tasks, activity_logs, notifications, user_preferences, view_configurations.

Principes :
- **Un seul modèle de tâches** pour toutes les vues. Hiérarchie (`parent_id` + `order` réel) indépendante des dépendances (`task_dependencies`).
- Identifiants UUID immuables ; `tasks.num` numéro lisible immuable par projet (syntaxe `12FS+3j`) ; le **WBS est calculé**, jamais saisi.
- Positions/présentation du Mind Map (repli, couleur, icône) dans `mindmap_nodes`, séparées des données métier.
- Achats (`purchases`) rattachés à une tâche (ou au projet) et modifiés par les mêmes opérations que les tâches (`purchase.create/update/delete`, annulation, temps réel) ; ils n'entrent pas dans le calcul du planning. Budget achats : `projects.purchase_budget`.
- Dates de planification en `timestamp without time zone` = heure murale du projet (cf. moteur). Dates d'audit en `timestamptz`.
- Colonnes calculées (`start`, `finish`, `wbs`, marges, `critical`) persistées comme cache pour les listes et le portefeuille ; la source de vérité reste le recalcul du moteur.
- Baselines immuables : un index déjà utilisé n'est jamais écrasé.

## Synchronisation entre vues : le flux d'une modification

```
 Mind Map / Gantt / Liste / Kanban / Panneau
            │  commande (createSibling, indent, task.work…)
            ▼
   Opérations (lib/ops.ts)  ──►  applyOps() + recompute() côté client  ──► toutes les vues se mettent à jour (même store)
            │  POST /api/projects/:id/ops  (lot, file d'attente, réessai hors ligne)
            ▼
   Serveur : session → permissions par projet → verrou du projet (SELECT … FOR UPDATE)
            → recharge l'état de référence → applyOps() (mêmes règles) → recompute() (moteur)
            → persistDiff() (upsert des lignes modifiées) → version + 1 → journal d'audit
            ▼
   Réponse : instantané de référence → remplace l'état local (les lots encore en attente sont rejoués par‑dessus)
   SSE /events → les autres utilisateurs ouverts sur le projet rechargent l'instantané
```

- **Une seule implémentation des règles** : les opérations et le moteur sont exécutés à l'identique côté client (latence nulle) et serveur (autorité).
- **Annuler/rétablir** : chaque lot calcule ses opérations inverses (`invertOps`) à partir de l'état avant application ; l'annulation est elle‑même un lot d'opérations envoyé au serveur (donc synchronisé et journalisé).
- **Conflits** : les opérations expriment une intention (« renommer », « déplacer sous X ») et sont rejouées sur l'état serveur le plus récent ; une opération devenue invalide (tâche supprimée par un autre, cycle) est refusée (422) et annulée localement avec un message.

## Sécurité

- Sessions : cookie `HttpOnly`, `SameSite=Lax`, `Secure` en HTTPS ; jeton jamais stocké en clair ; expiration 14 j ; révocation à la désactivation / au changement de mot de passe.
- Mots de passe : bcrypt coût 12, politique 10 caractères + lettres + chiffres ; limitation des tentatives (8 / 15 min par IP + e‑mail) ; temps de réponse constant si l'utilisateur n'existe pas.
- CSRF : vérification de l'en‑tête `Origin` sur toute requête de modification + SameSite.
- Permissions **vérifiées côté serveur** sur chaque route (`server/permissions.ts`) :

| Rôle projet | Lire | Suivi (statut, %, réel, notes) | Planifier (structure, durées, liens, affectations) | Gérer (paramètres, membres, baselines) |
|---|---|---|---|---|
| Administrateur | ✔ | ✔ | ✔ | ✔ |
| Chef de projet | ✔ | ✔ | ✔ | ✔ |
| Team Leader | ✔ | ✔ | ✔ | — |
| Collaborateur | ✔ | ✔ | — | — |
| Lecteur | ✔ | — | — | — |
| Client externe | ✔ (projets de son client uniquement, sans coûts) | — | — | — |

- En‑têtes : `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, HSTS (Caddy).
- Pièces jointes : stockées hors webroot, noms aléatoires, téléchargement forcé (`attachment`), extensions exécutables refusées, taille limitée.
- Import : taille limitée (15 Mo, 10 000 tâches), parseurs XML sans entités externes, Excel lu avec ExcelJS.

## Évolutions d'architecture prévues

- Plusieurs instances applicatives : remplacer le bus SSE en mémoire par PostgreSQL `LISTEN/NOTIFY`.
- Très gros projets (> 10 000 tâches) : réponses différentielles au lieu de l'instantané complet, recalcul dans un Web Worker côté client.
- Préférences de colonnes/vues : aujourd'hui en `localStorage` ; la table `view_configurations` est prête pour les vues partagées.
