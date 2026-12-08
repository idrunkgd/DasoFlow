# TASKS — état d'avancement

Légende : ✅ fait et testé · 🟡 partiel · ⬜ à faire. Mise à jour : 29/11/2026.

## Ergonomie ✅
- ✅ Structure du projet : types par niveau (Workpackage / Livrable / Tâche / Sous-tâche, renommables), migration 0002 ; Kanban par défaut sur les tâches ; type affiché (fiche, Mind Map) ; bulle du nom complet rendue au-dessus de tout, lisible à tout zoom
- ✅ Kanban : cartes « Tâches finales » ou « Niveau N » (ex. WP › Livrable › Tâche → niveau 3), jalons masquables, regroupement par niveau supérieur, fil d'Ariane sur les cartes, préférences mémorisées par projet
- ✅ Mind Map : nom complet au survol d'un nœud tronqué ; sélection corrigée après collage ; sélection au rectangle ; copier-coller fiable (Safari, navigateur intégré)
- ✅ Mind Map : coller une liste (Excel, Word, texte indenté) ou importer un fichier sous la tâche sélectionnée ; copie des branches en texte indenté vers Excel/Word ; correction d'une boucle de rendu en sélection multiple
- ✅ Comptes en 2 groupes (Utilisateur / Administrateur) avec droits côté serveur ; « Mon compte » (changement de mot de passe) ; plus de fenêtres prompt() dans l'administration
- ✅ Achats : nœuds dans le Mind Map (Alt+A), fiche de saisie, glisser pour rattacher, totaux par branche ; onglet Achats (budget, engagé, reste, cumul, mensuel, tableau éditable, lots, export Excel/CSV) ; migration 0001
- ✅ Mode simple par défaut (navigation, onglets, Gantt à 6 colonnes, panneau de tâche épuré, création de projet avec code automatique) ; mode expert en un clic
- ✅ Liens entre tâches au clic dans le Gantt (bouton « Lier » : clic sur une tâche puis sur la suivante, enchaînable) ; poignée de liaison visible au survol
- ✅ Clic sur une flèche : type (Fin → Début, Début → Début, Fin → Fin, Début → Fin), décalage en jours (ex. SS+5 j, FS+5 j, négatif = chevauchement), suppression, phrase en clair
- ✅ Fiche tâche (mode simple) : « Dépend de » avec type et décalage par lien
- ✅ Suppression d’une ressource du pool : aperçu des tâches et projets touchés, retrait des affectations via le moteur (recalcul, temps réel), alerte si du travail réel est perdu

## Phase 1 — Architecture, base de données, authentification ✅
- ✅ Monorepo pnpm : `packages/engine` (moteur pur) + `apps/web` (Next.js 15)
- ✅ Schéma complet (28 tables) et migration initiale versionnée (Drizzle)
- ✅ Authentification par sessions, bcrypt, limitation des tentatives, protection CSRF
- ✅ Docker Compose (PostgreSQL + app + Caddy HTTPS), `.env.example`, sauvegarde/restauration
- ✅ Données initiales : organisation, calendrier belge, administrateur, projet de démonstration

## Phase 2 — Projets et tâches ✅
- ✅ Création, liste, recherche, regroupement par client, favoris, archivage
- ✅ Duplication, modèles (enregistrer comme modèle, créer depuis un modèle)
- ✅ Paramètres projet (date de début, date d'état, calendrier, budget, statut, couleur)
- ✅ Membres et rôles par projet
- ✅ Panneau latéral de tâche accessible depuis toutes les vues
- 🟡 Checklist, commentaires, mentions, historique par tâche : tables créées, interface ⬜

## Phase 3 — Mind Mapping ✅
- ✅ Entrée / Tab / Maj+Tab / F2 / Suppr / Ctrl+Z / Ctrl+Maj+Z / Ctrl+C/X/V / Ctrl+D / flèches / Échap / Espace+glisser
- ✅ Saisie directe (taper sur un nœud sélectionné commence l'édition), focus automatique à la création
- ✅ Dispositions horizontale, verticale, radiale (ELK), placement automatique
- ✅ Repli/déploiement, sélection multiple (Maj/Ctrl+clic, rectangle), glisser‑déposer de branches
- ✅ Recherche, couleurs et icônes par branche, étiquettes, minimap, zoom, plein écran
- ✅ Mode brainstorming / mode projet (WBS, durée, dates, responsables, statut, avancement, retard)
- ✅ Dépendances affichées distinctement des liens hiérarchiques
- ✅ Export PNG / SVG / PDF ; sauvegarde automatique
- ✅ Nœuds dimensionnés selon le texte : les noms longs passent à la ligne (largeur max 260 px), plus de libellé tronqué
- ⬜ Notes éditables directement dans le nœud (aujourd'hui via le panneau)

## Phase 4 — Moteur de planification ✅ (voir SCHEDULING_ENGINE.md)
- ✅ Calendriers (global, projet, tâche, ressource, exceptions, temps partiel, nuit, fériés belges)
- ✅ Modes auto / manuel / non planifié ; types unités fixes / travail fixe / durée fixe ; Effort Driven
- ✅ Matrice de règles complète et testée
- ✅ FS/SS/FF/SF, décalages, syntaxe `12FS+3j;15SS-2j`, numéros immuables, détection de cycles
- ✅ Contraintes (8 types), échéances, conflits signalés, CPM, marges libre/totale, critique / proche du critique
- ✅ Récapitulatives et jalons ; dates réelles
- ✅ 86 tests unitaires, 5 000 tâches en ~115 ms
- ⬜ Replanification du travail restant après la date d'état
- ⬜ Décalages en temps écoulé et en %

## Phase 5 — Gantt et synchronisation ✅
- ✅ Tableau éditable type tableur (flèches, Entrée/F2, saisie directe, Tab, Échap, Inser, Suppr)
- ✅ 28 colonnes ; masquables, réordonnables (glisser l'en‑tête), redimensionnables, persistées
- ✅ Indentation (Alt+Maj+→/←), déplacement (Alt+Maj+↑/↓), WBS automatique, ligne de saisie rapide
- ✅ Barres : déplacement (contrainte « Début au plus tôt »), redimensionnement (durée), création de liens à la souris
- ✅ Mode liaison utilisable depuis l'arborescence de gauche comme depuis les barres ; sélectionner une ligne fait défiler le planning jusqu'à sa barre
- ✅ Zoom jour/semaine/mois/trimestre/année, ajustement au projet, aujourd'hui, jours chômés
- ✅ Chemin critique, marges, baseline 0, ligne de date d'état, filtres (texte, critiques), repli des groupes
- ✅ Virtualisation verticale (TanStack Virtual), défilement synchronisé, séparateur redimensionnable
- ✅ Synchronisation instantanée et bidirectionnelle avec le Mind Map (store unique) et entre utilisateurs (SSE)
- ✅ Export PDF vectoriel du Gantt (A3 / A4 paysage, échelle ajustée, pagination, liens, légende) et impression via le PDF ; choix des workpackages à imprimer, option un workpackage par page
- ⬜ Regroupements dans le Gantt (par ressource, statut…) — disponibles dans le Kanban

## Phase 6 — Ressources, calendriers, charge 🟡
- ✅ Pool multiprojet (humaines, matériel, équipements, prestataires), coûts, compétences, compte lié
- ✅ Affectations multiples à pourcentages variables
- ✅ Charge jour/semaine/mois par projet, heatmap multiprojet sur 16 semaines, surallocations
- ✅ Gestion des calendriers et exceptions (Administration)
- ⬜ **Nivellement des ressources** avec prévisualisation et confirmation
- ⬜ Édition des horaires hebdomadaires d'un calendrier depuis l'interface (aujourd'hui : exceptions)

## Phase 7 — Kanban et suivi ✅
- ✅ Statuts par projet (7 statuts par défaut), Kanban glisser‑déposer
- ✅ Regroupement statut / responsable / priorité / lot ; filtres texte, étiquette, retard
- ✅ Changer de statut ne modifie jamais les dates
- ✅ Calendrier mensuel
- ⬜ Personnalisation des statuts depuis l'interface

## Phase 8 — Baselines, tableaux de bord, portefeuille 🟡
- ✅ 11 baselines immuables (0–10), affichage dans le Gantt et le tableau de bord
- ✅ Tableau de bord projet (avancement réel vs attendu, retards, bloquées, jalons, chemin critique, travail, coûts, budget)
- ✅ Portefeuille multiprojet (frise, avancement, budget)
- ✅ Rapport de statut : slides au choix (synthèse, planning, un slide par WP, chemin critique, budget, bloquants, retards, risques, échéances), météo auto ou imposée, présentation web dans un nouvel onglet (clavier, plein écran, vue d'ensemble), export PowerPoint modifiable et PDF
- ✅ Registre des risques + matrice 5×5
- ⬜ Colonnes d'écart baseline dans le Gantt, comparaison de deux baselines

## Phase 9 — Collaboration, permissions, historique 🟡
- ✅ Commentaires par tâche avec @mentions, notifications (cloche, e-mail SMTP facultatif), notification d'affectation, liens directs vers une tâche
- ✅ Checklist par tâche (cochable par les collaborateurs), compteur sur le Kanban
- ✅ Statut et avancement synchronisés (client et serveur), annulation groupée
- ✅ Ressource créée et liée à chaque nouveau compte
- ✅ Achats : tranches de facturation en % du montant de l'offre, date de sortie par tranche, trésorerie mensuelle par date de sortie, feuille Excel « Tranches »
- ✅ Sauvegardes quotidiennes intégrées (base + pièces jointes, rotation, téléchargement depuis l'administration)
- ✅ 6 rôles, permissions par projet vérifiées côté serveur, isolation des clients externes
- ✅ Journal d'audit (toutes les opérations), synchronisation entre utilisateurs, gestion des conflits
- ✅ Documents / pièces jointes
- ⬜ Commentaires, mentions, notifications (tables prêtes)

## Phase 10 — Import/export, optimisation, déploiement 🟡
- ✅ Export Excel, CSV, MS Project XML, OPML, JSON ; export PNG/SVG/PDF du Mind Map
- ✅ Import MS Project XML, Excel, CSV, OPML, FreeMind, XMind (Zen/2020+)
- ✅ `.mpp` explicitement refusé avec un message (pas de prise en charge prétendue)
- ✅ Image Docker multi‑étapes (tests exécutés pendant le build), HTTPS Caddy, sauvegardes
- ✅ Export PDF du Gantt mis en page (PNG du Gantt ⬜)
- ⬜ Test de charge navigateur à 5 000 tâches (le moteur est testé à 5 000)

## Tests
- `pnpm test` : 86 tests moteur + 21 tests web (opérations, annuler/rétablir, import/export)
- `pnpm --filter @dasoflow/web test:e2e` : 7 scénarios Playwright (connexion, vues, Mind Map au clavier synchronisé avec le Gantt, glisser‑déposer, saisie Gantt avec calcul des dates, permissions, export/réimport)
