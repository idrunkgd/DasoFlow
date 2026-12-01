# ROADMAP DasoFlow

Objectif : remplacer Microsoft Project et Planner au quotidien chez Dasolabs.

## Livré (v0.1 — novembre 2026)
Phases 1 à 5 complètes, 7 complète, 6/8/9/10 en grande partie : voir `TASKS.md`.

## Prochaines itérations

### v0.2 — Compléter le suivi collaboratif (priorité haute)
1. Commentaires et mentions (@) sur les tâches, notifications in‑app
2. Checklist et historique par tâche dans le panneau latéral
3. Personnalisation des statuts et des étiquettes depuis l'interface
4. Préférences de colonnes et vues enregistrées côté serveur (`view_configurations`)

### v0.3 — Ressources
1. **Nivellement des ressources** : algorithme série (priorité, marge totale, ordre WBS) respectant dépendances et contraintes, prévisualisation des décalages, confirmation avant application, annulable
2. Éditeur d'horaires hebdomadaires (temps partiel, équipes de nuit) dans l'administration
3. Remplacement de ressource et recherche par compétence

### v0.4 — Pilotage
1. Date d'état : report du travail restant après la date d'état, avancement attendu
2. Colonnes d'écart baseline (début, fin, durée, travail, coût), comparaison de baselines
3. Export PDF/PNG du Gantt mis en page (A3/A4, légende, cartouche Dasolabs)
4. Coûts réels et courbe en S

### v0.5 — Échelle
1. Synchronisation multi‑instance via PostgreSQL LISTEN/NOTIFY
2. Réponses différentielles et recalcul dans un Web Worker (> 10 000 tâches)
3. Tests de charge navigateur à 5 000 tâches
