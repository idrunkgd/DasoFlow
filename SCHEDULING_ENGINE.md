# Moteur de planification DasoFlow

Package : `packages/engine` (`@dasoflow/engine`). TypeScript pur, **aucune dépendance** (ni UI, ni base de données, ni date système).
Le même code s'exécute dans le navigateur (recalcul instantané après chaque modification) et sur le serveur (valeurs de référence persistées).

```
pnpm test:engine        # 86 tests (calendriers, liens, CPM, contraintes, règles Travail/Durée/Unités, 5 000 tâches)
```

## 1. Représentation du temps

| Grandeur | Unité de stockage |
|---|---|
| Instant | **minutes murales** depuis 1970‑01‑01 00:00 dans le fuseau du projet, sans conversion de fuseau (`time.ts`) |
| Durée, travail, décalage, marges | minutes ouvrées (entiers) |
| Unités d'affectation | réel, 1 = 100 % |
| Conversion d'affichage | 1 j = `minutesPerDay` (480), 1 sem = `minutesPerWeek` (2 400), 1 mois = `daysPerMonth` × 1 j (20 j) |

Pas d'heure d'été, pas de dépendance à l'horloge de la machine : mêmes entrées → mêmes sorties.

## 2. Calendriers (`calendar.ts`, `holidays.ts`)

- Semaine type : 7 jours × intervalles `[début, fin)` en minutes depuis minuit (pauses = trous entre intervalles).
- Exceptions par plage de dates : jour chômé (férié, congé, absence) ou horaires spécifiques (samedi travaillé…). La dernière exception gagne.
- Héritage `baseId` : un calendrier ressource hérite des horaires et fériés du calendrier projet et ajoute ses congés / temps partiel.
- Travail de nuit : intervalle découpé sur deux jours (`[1320,1440]` J et `[0,360]` J+1).
- Intersection tâche × ressource (`WorkCalendar.intersect`) lorsqu'une tâche a son propre calendrier.
- Calendrier belge par défaut : lun–ven 08:00–12:00 / 13:00–17:00 et les 10 fériés légaux (Pâques calculé : lundi de Pâques, Ascension, Pentecôte).

Opérations : `addWorking`, `subtractWorking`, `workingBetween`, `nextWorkingTime`, `prevWorkingEnd`.
Convention MS Project : une tâche de 1 j commençant lundi 08:00 finit **lundi 17:00** (pas mardi 08:00) ; le successeur FS démarre au prochain instant ouvré.

## 3. Modes et types de tâches

| Mode | Comportement |
|---|---|
| `AUTO` | dates calculées par le moteur |
| `MANUAL` | dates saisies conservées (`manualStart`/`manualFinish`), même si les liens les contredisent ; la tâche reste prédécesseur |
| `UNSCHEDULED` | pas de dates (brainstorming) ; les liens qui la touchent sont ignorés avec avertissement |

## 4. Règles Travail = Durée × Unités (`rules.ts`)

Modèle : chaque affectation porte ses unités `u` et son travail `w`. Durée d'une affectation = `w / u` ; durée de la tâche = la plus longue. Sur calendriers identiques et répartition uniforme : **Travail = Durée × Σ Unités**.
Chaque modification renvoie l'identifiant de la règle appliquée (traçable, testé).

### Matrice

| Modification | Unités fixes | Travail fixe | Durée fixe |
|---|---|---|---|
| **Durée** | travail recalculé (`w = D × u`) | unités recalculées (`u = w / D`) | travail recalculé |
| **Travail** | durée recalculée | durée recalculée | unités recalculées |
| **Unités** d'une ressource | durée recalculée (travail conservé) | durée recalculée (travail conservé) | travail recalculé (durée conservée) |
| **Ajout** ressource, Effort Driven | travail total conservé et réparti au prorata des unités → durée réduite | idem | durée et travail conservés → unités de chacun réduites |
| **Ajout** ressource, sans effort | durée conservée, travail augmenté | *(impossible : travail fixe = toujours effort)* | durée conservée, travail augmenté |
| **Retrait** ressource, Effort Driven | travail réparti sur les restantes → durée allongée | idem | unités des restantes augmentées |
| **Retrait** ressource, sans effort | travail de la ressource retiré ; durée = max restantes | — | travail retiré, durée conservée |
| **Changement de type / Effort Driven** | aucun recalcul | `effortDriven` forcé à vrai | aucun recalcul |

**Affectation initiale** (aucune ressource avant) : jamais de redistribution d'effort.
- sans travail estimé : durée conservée, `w = D × u` ;
- avec travail estimé (saisi en phase d'estimation) : travail conservé et durée déduite (unités / travail fixes) ou unités déduites (durée fixe).

**Retrait de la dernière ressource** : la durée est conservée, le travail redevient une estimation.

Exemple du cahier des charges (testé) : 80 h, une ressource à 100 % → 10 j ; ajout d'une 2ᵉ ressource à 100 % sur unités fixes pilotées par l'effort → **5 j, 80 h** (40 h chacune).

Une récapitulative ne reçoit jamais d'affectation (comme MS Project).

## 5. Dépendances

- Types FS, SS, FF, SF ; décalages positifs / négatifs exprimés en temps ouvré du calendrier du successeur.
- Syntaxe (colonne Prédécesseurs, `predecessors.ts`) : `12`, `12FS+3j`, `15SS-2j`, `12FS;15FF+1j`, `4DD+2h` (abréviations FR acceptées : FD, DD, FF, DF). Unités : min, h, j/d, sem/s/w, mois/mo. Sans unité = jours.
- Les numéros (`Task.num`) sont **immuables** et indépendants du WBS (jamais réutilisés).
- Cycles : `findCycle()` refuse la création d'un lien circulaire, y compris les boucles implicites via la hiérarchie (lien vers sa propre récapitulative). Le moteur, s'il reçoit malgré tout un cycle (import), ignore le lien fautif et le signale (`CYCLE`).
- Liens vers une récapitulative : FS/SS s'appliquent à toutes ses sous‑tâches ; FF/SF refusés (signalés). Liens depuis une récapitulative : partent de sa date de début/fin calculée.

## 6. Algorithme de planification (`scheduler.ts`)

1. **Hiérarchie** : arbre `parentId + order`, WBS `1`, `1.1`, `1.1.1`… généré à chaque calcul.
2. **Graphe étendu** : arcs de dépendances (expansés pour les récapitulatives) + arcs de synthèse enfant → parent. Tri topologique (Kahn).
3. **Passe avant** (dates au plus tôt) pour chaque feuille automatique :
   `début ≥ max(début projet, FS : fin préd + décalage, SS : début préd + décalage, SNET)` ;
   `fin ≥ max(FF : fin préd + décalage, SF : début préd + décalage, FNET)` ;
   le début est calé sur le prochain instant ouvré ; un jalon reste sur la fin de période de son prédécesseur (vendredi 17:00).
   Avec affectations : chaque affectation est planifiée sur le calendrier de sa ressource (∩ calendrier de tâche) ; fin de tâche = fin de la plus longue.
4. **Contraintes** (honorées comme MS Project, conflits signalés `CONSTRAINT_CONFLICT`) : MSO/MFO fixent la date ; SNLT/FNLT plafonnent ; ALAP placée sur ses dates au plus tard après la passe arrière.
5. **Réel** : `actualStart` / `actualFinish` priment sur le calcul.
6. **Passe arrière** (dates au plus tard) depuis la fin du projet, bornée par échéances, FNLT/MFO, SNLT/MSO ; les sous‑tâches héritent de la borne de leur récapitulative.
7. **Marges** : totale = `min(LS − ES, LF − EF)` en temps ouvré ; libre = écart minimal avec les successeurs (bornée par la totale). **Critique** : marge totale ≤ 0 (paramétrable) et tâche non terminée. **Proche du critique** : marge ≤ 2 j.
8. **Récapitulatives** : début min, fin max, **durée ouvrée entre ces dates** (pas la somme), travail et coûts sommés, avancement pondéré par la durée, marge = min des sous‑tâches.
9. **Échéance** : ne déplace pas la tâche ; dépassement → `DEADLINE_MISSED` et marge négative.

Complexité O(n + liens) par passe. Mesuré : **1 000 tâches ≈ 26 ms, 5 000 tâches / 3 800 liens ≈ 115 ms** (test de performance inclus).

## 7. Charge des ressources (`load.ts`)

Répartition à profil plat du travail de chaque affectation sur le temps ouvré de la ressource, par jour ; capacité = temps ouvré × capacité maximale ; surallocation si travail > capacité. Agrégée par semaine / mois dans les vues Ressources (projet et multiprojet).

## 8. Limites connues (documentées, à traiter dans la roadmap)

- Les dates au plus tard d'une tâche multi‑ressources sur calendriers différents utilisent le calendrier de la tâche (approximation).
- Profils d'affectation (contours) non gérés : répartition uniforme.
- Le nivellement des ressources n'est pas encore implémenté (phase 6b).
- La date d'état (Status Date) est stockée et affichée mais ne replanifie pas encore le travail restant après elle.
- Décalages en temps écoulé (« 3ej ») et en pourcentage non pris en charge.
