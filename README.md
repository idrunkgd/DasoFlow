# DasoFlow
### From ideas to execution. A Dasolabs product.

Gestion et planification de projets industriels IT/OT : **Mind Map, Gantt, Liste, Kanban, Calendrier, Ressources, Risques et Tableau de bord** sur un modèle de données unique, avec un moteur de planification déterministe inspiré de Microsoft Project. Auto‑hébergeable, sans dépendance SaaS.

- `SCHEDULING_ENGINE.md` — règles de calcul (calendriers, Travail/Durée/Unités, Effort Driven, CPM)
- `ARCHITECTURE.md` — architecture, flux de synchronisation, sécurité, rôles
- `TASKS.md` — état d'avancement détaillé · `ROADMAP.md` — prochaines étapes

## Démarrage en développement (Mac)

Prérequis : Node.js 22, pnpm (`corepack enable`), Docker Desktop (ou PostgreSQL 16 local).

```bash
pnpm install
docker compose -f docker-compose.dev.yml up -d --wait# PostgreSQL sur localhost:54329 (port dédié pour éviter les conflits)
cp apps/web/.env.example apps/web/.env              # ou créer le fichier, voir ci-dessous
pnpm db:deploy                                      # applique les migrations
pnpm db:seed                                        # calendrier belge, admin, projet de démonstration
pnpm dev                                            # http://localhost:3100
```

`apps/web/.env` :
```
DATABASE_URL=postgresql://dasoflow:dasoflow@127.0.0.1:54329/dasoflow
APP_URL=http://localhost:3100
```

Connexion initiale : `admin@dasolabs.be` / `DasoFlow2026` (modifiable via `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` avant le seed). **Changez ce mot de passe** dans Administration.

Le serveur de développement écoute sur le port **3100** (le port 5000 est pris par AirPlay sur macOS).

## Déploiement sur le VPS

```bash
git clone <dépôt> /opt/dasoflow && cd /opt/dasoflow
cp .env.example .env        # DOMAIN, POSTGRES_PASSWORD, SEED_ADMIN_PASSWORD…
docker compose up -d --build
```

- Caddy obtient automatiquement le certificat HTTPS pour `DOMAIN` (ports 80/443 ouverts, DNS pointant vers le VPS).
- Au démarrage, le conteneur applique les migrations puis les données initiales (idempotent ; `SEED_ON_START=false` pour désactiver).
- Les tests du moteur et de l'application sont exécutés pendant le build de l'image : un build qui casse une règle de calcul échoue.

**Coolify** : créer une ressource « Docker Compose » pointant sur ce dépôt, ou une application « Dockerfile » + une base PostgreSQL gérée par Coolify (définir alors `DATABASE_URL`, `APP_URL`, `COOKIE_SECURE=true`, `SEED_ADMIN_PASSWORD` ; le Caddy du compose n'est pas nécessaire, Coolify gère le HTTPS).

### Sauvegarde / restauration
```bash
./scripts/backup.sh                       # dump PostgreSQL + pièces jointes dans ./backups (rotation 30 j)
./scripts/restore.sh backups/dasoflow-AAAAMMJJ-HHMMSS.dump [backups/uploads-….tar.gz]
```
Planification conseillée : `15 2 * * * cd /opt/dasoflow && ./scripts/backup.sh >> backups/backup.log 2>&1`

## Tests

```bash
pnpm test                                            # moteur (86) + web (21)
pnpm --filter @dasoflow/web build && pnpm start &    # puis :
pnpm --filter @dasoflow/web test:e2e                 # 7 scénarios Playwright (navigateur Chrome)
```

## Mode simple / mode expert

Par défaut, DasoFlow s'ouvre en **mode simple** : Vue d'ensemble, Rapport, Mind Map, Gantt (6 colonnes), Kanban et Paramètres ; le panneau d'une tâche se limite au statut, à l'avancement, à la durée en jours, aux dates, à « Commence après », aux responsables et aux notes.
Le bouton **Mode simple / Mode expert** (en bas de la navigation) affiche tous les paramètres MS Project (types de tâche, Effort Driven, contraintes, chemin critique, marges, baselines, ressources, risques…). Rien n'est perdu en changeant de mode : c'est seulement l'affichage.

## Comptes : Utilisateur et Administrateur

Dans **Administration → Comptes**, l'administrateur crée les comptes de ses collègues (e-mail, nom, groupe, mot de passe initial). Chacun change ensuite son mot de passe en cliquant sur son nom en bas de la navigation (**Mon compte**).

Le bouton **Modifier** d'un compte permet à l'administrateur de changer son **nom**, son **e-mail** (identifiant de connexion, unique) et son **mot de passe** (saisi ou généré). Un changement d'e-mail ou de mot de passe ferme toutes les sessions ouvertes de ce compte ; la modification est tracée dans le journal d'audit (ancien et nouvel e-mail, jamais le mot de passe).

| | Utilisateur | Administrateur |
|---|---|---|
| Voir tous les projets, y travailler (tâches, planning, Mind Map, achats, Kanban) | ✅ | ✅ |
| Créer un projet ; en régler paramètres, membres et budget (projets dont il est chef) | ✅ | ✅ (tous les projets) |
| Comptes, pool de ressources, calendriers, journal d'audit | — | ✅ |

Les droits sont vérifiés côté serveur. Une affectation explicite dans les membres d'un projet prime (par exemple « Lecteur » pour restreindre un utilisateur sur un projet). Les rôles avancés (Team Leader, Collaborateur, Lecteur, Client externe) restent disponibles en mode expert.

## Importer des tâches dans un projet existant

- **Mind Map, coller une liste** : sélectionnez la tâche de rattachement, puis **Ctrl+V** (⌘V) une liste copiée depuis Excel (la colonne donne le niveau, une cellule numérique après le nom = durée en jours), Word ou un texte indenté. Une copie de tableau avec en-tête « Nom » utilise les colonnes du modèle d'import (Niveau, Durée, Prédécesseurs…). **Ctrl+Z** annule.
- **Mind Map, bouton Importer** : un fichier Excel, CSV, MS Project XML, OPML, FreeMind ou XMind est importé sous la tâche sélectionnée (ou au premier niveau si rien n'est sélectionné).
- **Paramètres › Importer** : même import, ajouté à la fin du projet.

## Structure du projet et Kanban

Chaque niveau du Mind Map a un type : par défaut **1 = Workpackage, 2 = Livrable, 3 = Tâche, 4 = Sous-tâche** (renommables par projet dans **Paramètres › Structure du projet**, qui définit aussi le « niveau des tâches »). Le type s'affiche dans la fiche et dans le Mind Map en mode projet.

Le **Kanban** affiche par défaut les **tâches et sous-tâches** (à partir du niveau des tâches), jamais les workpackages ni les livrables, même vides. La liste **Cartes** propose aussi « Livrables uniquement », « Workpackages uniquement »… et « Tous les éléments finaux ». Le bouton **Jalons** les masque ; **Regrouper par › Niveau supérieur** crée une colonne par livrable. Ces choix sont mémorisés par projet.

## Achats et budget

- **Mind Map** : sélectionnez une tâche puis **Alt+A** (**⌥A** sur Mac) ou le bouton **Achat**. L'achat devient un nœud sous la tâche (son « N+1 ») et sa fiche s'ouvre : libellé, montant HT, date de dépense, fournisseur, référence, statut (Prévu, Commandé, Reçu, Facturé). **Entrée** passe au champ suivant ; sur un nœud achat, **Entrée** crée l'achat suivant sous la même tâche. Glisser un achat sur une autre tâche change son rattachement. Le bouton **€** masque ou affiche les achats ; en mode projet, chaque branche affiche son total.
- **Onglet Achats** : budget achats du projet (modifiable par le chef de projet ou un administrateur), total, engagé, reste disponible ou dépassement, cumul dans le temps par rapport au budget, dépenses par mois, tableau complet éditable (tri, filtres par lot et statut), répartition par lot, export **Excel** (avec formules et synthèse) et **CSV**.
- Les achats n'influencent pas le planning. Supprimer une tâche supprime ses achats (Ctrl+Z les restaure).

## Rapport de statut (slides)

Onglet **Rapport** : génère en un clic les slides de statut du projet, avec aperçu immédiat.

- **Contenu au choix** : page de titre, synthèse globale (indicateurs, météo, faits marquants, décisions attendues), planning et jalons, **un slide par workpackage** (chaque lot peut être inclus ou exclu), chemin critique, budget et achats, points bloquants, tâches en retard, risques, prochaines échéances.
- **Situation au** : date du rapport (retards et avancement attendu calculés à cette date) ; **horizon** des prochaines échéances : 7 à 60 jours.
- **Météo** (vert / orange / rouge) calculée automatiquement pour le projet et chaque lot (tâches critiques en retard, glissement vs baseline 0, avancement sous l'attendu, retards, blocages, dépassement du budget achats), avec ses raisons ; le chef de projet peut l'imposer.
- **Points bloquants** : tâches au statut « Bloqué » ou dont le champ *Obstacles* est rempli.
- **Présenter (web)** : ouvre les slides dans un nouvel onglet du navigateur, une slide à la fois, à la taille de la fenêtre. Flèches / Espace / clic pour naviguer, **F** plein écran, **G** vue d'ensemble, Début / Fin. Les données sont celles du projet en direct, et un commentaire modifié dans l'onglet Rapport apparaît aussitôt dans la présentation. Le lien (avec le numéro de slide) peut être partagé avec un collègue qui a accès au projet.
- **Export PowerPoint** (formes, textes et tableaux natifs, entièrement modifiables) ou **PDF** (identique à l'aperçu). Les longs tableaux sont paginés automatiquement.
- Réglages et commentaires mémorisés dans le navigateur, par projet.

## Raccourcis essentiels

| Mind Map | | Gantt / Liste | |
|---|---|---|---|
| Entrée | tâche sœur | Entrée / F2 / saisie directe | éditer la cellule |
| Tab | sous‑tâche | Tab / Maj+Tab | cellule suivante / précédente |
| Maj+Tab | remonter d'un niveau | Alt+Maj+→ / ← | indenter / désindenter |
| F2 | renommer | Alt+Maj+↑ / ↓ | monter / descendre |
| Suppr | supprimer | Inser | insérer une tâche |
| Ctrl+C / X / V / D | copier / couper / coller / dupliquer | Suppr | supprimer les lignes |
| Ctrl+. | replier / déployer | Ctrl+I | ouvrir le détail |
| Glisser le fond / Espace + glisser | déplacer la carte / sélection au rectangle | Ctrl+F | filtrer |
| Ctrl+Z / Ctrl+Maj+Z | annuler / rétablir (partout) | Ctrl+K | palette de commandes (partout) |

Colonne Prédécesseurs : `12`, `12FS+3j`, `15SS-2j`, `12FS;15FF+1j` (les numéros sont ceux de la colonne ID, immuables).

## Identité visuelle

Charte Dasolabs (Midnight Indigo `#202037`, Electric Blue `#3434E8`, Silver Comet `#F1F1F6`, DM Sans / DM Mono, pictogramme « d »). Toutes les couleurs sont des **design tokens** modifiables dans `apps/web/src/app/globals.css` (bloc `:root` et `.dark`).
