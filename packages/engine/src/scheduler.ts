import { buildCalendars, WorkCalendar } from "./calendar";
import { buildHierarchy } from "./hierarchy";
import type {
  Conflict,
  EngineAssignment,
  EngineDependency,
  EngineTask,
  ScheduleInput,
  ScheduleResult,
  TaskResult,
} from "./types";

interface Edge {
  from: string;
  to: string;
  dep?: EngineDependency;
}

interface Work {
  start: number | null;
  finish: number | null;
  dur: number;
  es: number | null;
  ef: number | null;
  ls: number | null;
  lf: number | null;
  lfBound: number;
  conflicts: Conflict[];
}

const INF = Number.POSITIVE_INFINITY;
const now = () => Date.now();

/**
 * Calcule le planning complet d'un projet (passe avant / passe arrière CPM).
 * Fonction pure : mêmes entrées → mêmes sorties. Voir SCHEDULING_ENGINE.md.
 */
export function schedule(input: ScheduleInput): ScheduleResult {
  const t0 = now();
  const calendars = buildCalendars(input.calendars);
  const projectCal = calendars.get(input.projectCalendarId);
  if (!projectCal) throw new Error(`Calendrier projet introuvable : ${input.projectCalendarId}`);
  const criticalSlack = input.criticalSlackMin ?? 0;
  const nearCriticalSlack = input.nearCriticalSlackMin ?? 2 * projectCal.minutesPerDay;

  const h = buildHierarchy(input.tasks);
  const tasks = h.byId;
  const conflicts: Conflict[] = [];

  const resources = new Map((input.resources ?? []).map((r) => [r.id, r]));
  const assignmentsByTask = new Map<string, EngineAssignment[]>();
  for (const a of input.assignments ?? []) {
    if (!tasks.has(a.taskId)) continue;
    const l = assignmentsByTask.get(a.taskId) ?? [];
    l.push(a);
    assignmentsByTask.set(a.taskId, l);
  }

  const taskCal = (t: EngineTask): WorkCalendar => (t.calendarId ? calendars.get(t.calendarId) : undefined) ?? projectCal;
  const intersectCache = new Map<string, WorkCalendar>();
  const assignmentCal = (t: EngineTask, a: EngineAssignment): WorkCalendar => {
    const r = resources.get(a.resourceId);
    const rc = r?.calendarId ? calendars.get(r.calendarId) : undefined;
    if (!rc) return taskCal(t);
    if (!t.calendarId) return rc;
    const key = `${t.calendarId}|${rc.id}`;
    let c = intersectCache.get(key);
    if (!c) {
      c = WorkCalendar.intersect(key, taskCal(t), rc);
      intersectCache.set(key, c);
    }
    return c;
  };

  // ---- Statut planifié -------------------------------------------------------------
  const scheduledLeaf = (t: EngineTask) => t.mode !== "UNSCHEDULED";
  const isScheduled = new Map<string, boolean>();
  const computeScheduled = (id: string): boolean => {
    const hit = isScheduled.get(id);
    if (hit !== undefined) return hit;
    const kids = h.children.get(id) ?? [];
    const v = kids.length === 0 ? scheduledLeaf(tasks.get(id)!) : kids.map((k) => computeScheduled(k.id)).some(Boolean);
    isScheduled.set(id, v);
    return v;
  };
  for (const id of h.outline) computeScheduled(id);

  // ---- Graphe étendu -------------------------------------------------------------
  const edges: Edge[] = [];
  for (const t of tasks.values()) {
    if (t.parentId && tasks.has(t.parentId) && isScheduled.get(t.id)) edges.push({ from: t.id, to: t.parentId });
  }
  for (const d of input.dependencies) {
    const p = tasks.get(d.predecessorId);
    const s = tasks.get(d.successorId);
    if (!p || !s) continue;
    if (d.predecessorId === d.successorId) {
      conflicts.push({ code: "CYCLE", taskId: s.id, dependencyId: d.id, message: "Une tâche ne peut pas dépendre d'elle-même" });
      continue;
    }
    if (!isScheduled.get(p.id) || !isScheduled.get(s.id)) {
      conflicts.push({
        code: "LINK_TO_UNSCHEDULED",
        taskId: s.id,
        dependencyId: d.id,
        message: "Lien ignoré : une des tâches n'est pas planifiée",
      });
      continue;
    }
    if (h.ancestors(s.id).includes(p.id) || h.ancestors(p.id).includes(s.id)) {
      conflicts.push({
        code: "LINK_TO_ANCESTOR",
        taskId: s.id,
        dependencyId: d.id,
        message: "Lien ignoré : une tâche ne peut pas être liée à sa propre tâche récapitulative",
      });
      continue;
    }
    if (h.isSummary(s.id)) {
      if (d.type === "FF" || d.type === "SF") {
        conflicts.push({
          code: "LINK_SUMMARY_UNSUPPORTED",
          taskId: s.id,
          dependencyId: d.id,
          message: "Lien ignoré : les liens FF/SF vers une tâche récapitulative ne sont pas pris en charge",
        });
        continue;
      }
      for (const leaf of h.leafDescendants(s.id)) {
        if (isScheduled.get(leaf)) edges.push({ from: p.id, to: leaf, dep: d });
      }
    } else {
      edges.push({ from: p.id, to: s.id, dep: d });
    }
  }

  // ---- Tri topologique avec suppression des liens circulaires ----------------------
  const nodes = h.outline.filter((id) => isScheduled.get(id));
  let order: string[] = [];
  let activeEdges = edges;
  for (let guard = 0; guard < 1000; guard++) {
    const indeg = new Map(nodes.map((n) => [n, 0]));
    const out = new Map<string, Edge[]>();
    for (const e of activeEdges) {
      indeg.set(e.to, (indeg.get(e.to) ?? 0) + 1);
      const l = out.get(e.from) ?? [];
      l.push(e);
      out.set(e.from, l);
    }
    const queue = nodes.filter((n) => indeg.get(n) === 0);
    order = [];
    for (let i = 0; i < queue.length; i++) {
      const n = queue[i]!;
      order.push(n);
      for (const e of out.get(n) ?? []) {
        const v = (indeg.get(e.to) ?? 0) - 1;
        indeg.set(e.to, v);
        if (v === 0) queue.push(e.to);
      }
    }
    if (order.length === nodes.length) break;
    const done = new Set(order);
    const bad = new Set<string>();
    for (const e of activeEdges) {
      if (e.dep && !done.has(e.from) && !done.has(e.to)) bad.add(e.dep.id);
    }
    if (bad.size === 0) throw new Error("Hiérarchie circulaire détectée");
    // Retire un seul lien par itération pour ne pas supprimer plus que nécessaire.
    const victim = [...bad][0]!;
    const dep = input.dependencies.find((d) => d.id === victim)!;
    conflicts.push({
      code: "CYCLE",
      taskId: dep.successorId,
      dependencyId: victim,
      message: "Lien ignoré : il crée une boucle de dépendances",
    });
    activeEdges = activeEdges.filter((e) => e.dep?.id !== victim);
  }

  const incoming = new Map<string, Edge[]>();
  const outgoing = new Map<string, Edge[]>();
  for (const e of activeEdges) {
    (incoming.get(e.to) ?? incoming.set(e.to, []).get(e.to)!).push(e);
    (outgoing.get(e.from) ?? outgoing.set(e.from, []).get(e.from)!).push(e);
  }

  const w = new Map<string, Work>();
  for (const id of h.outline) {
    w.set(id, { start: null, finish: null, dur: 0, es: null, ef: null, ls: null, lf: null, lfBound: INF, conflicts: [] });
  }

  const lagShift = (cal: WorkCalendar, t: number, lag: number) => (lag >= 0 ? cal.addWorking(t, lag) : cal.subtractWorking(t, -lag));
  const lagUnshift = (cal: WorkCalendar, t: number, lag: number) => (lag >= 0 ? cal.subtractWorking(t, lag) : cal.addWorking(t, -lag));

  const durationOf = (t: EngineTask) => (t.isMilestone ? 0 : Math.max(0, t.durationMin));
  const snapStart = (cal: WorkCalendar, t: number, dur: number) => {
    if (dur > 0) return cal.nextWorkingTime(t);
    // Un jalon reste à la fin de la période de son prédécesseur (vendredi 17:00).
    return cal.isWorkingInstantOrEnd(t) ? t : cal.nextWorkingTime(t);
  };

  /** Fin d'une tâche feuille démarrant à `start`, en tenant compte des calendriers des ressources. */
  const finishFrom = (t: EngineTask, cal: WorkCalendar, start: number, dur: number): { start: number; finish: number } => {
    const asg = (assignmentsByTask.get(t.id) ?? []).filter((a) => a.units > 0 && a.workMin > 0);
    if (asg.length === 0 || t.isMilestone) return { start, finish: cal.addWorking(start, dur) };
    let s = INF;
    let f = -INF;
    for (const a of asg) {
      const ac = assignmentCal(t, a);
      const as = ac.nextWorkingTime(start);
      const af = ac.addWorking(as, Math.round(a.workMin / a.units));
      s = Math.min(s, as);
      f = Math.max(f, af);
    }
    return { start: s, finish: f };
  };

  // ---- Passe avant -------------------------------------------------------------
  const projectStart = projectCal.nextWorkingTime(input.projectStart);
  for (const id of order) {
    const t = tasks.get(id)!;
    const cur = w.get(id)!;
    if (h.isSummary(id)) {
      let s = INF;
      let f = -INF;
      for (const k of h.children.get(id) ?? []) {
        const kw = w.get(k.id)!;
        if (kw.start !== null && kw.finish !== null) {
          s = Math.min(s, kw.start);
          f = Math.max(f, kw.finish);
        }
      }
      if (s !== INF) {
        cur.start = cur.es = s;
        cur.finish = cur.ef = f;
        cur.dur = taskCal(t).workingBetween(s, f);
      }
      continue;
    }
    const cal = taskCal(t);
    const dur = durationOf(t);

    if (t.mode === "MANUAL") {
      const s = t.manualStart ?? projectStart;
      const f = t.manualFinish ?? cal.addWorking(snapStart(cal, s, dur), dur);
      cur.start = cur.es = s;
      cur.finish = cur.ef = Math.max(s, f);
      cur.dur = cal.workingBetween(cur.start, cur.finish);
      continue;
    }

    let lower = projectStart;
    let finishLower = -INF;
    for (const e of incoming.get(id) ?? []) {
      if (!e.dep) continue;
      const pw = w.get(e.from)!;
      if (pw.start === null || pw.finish === null) continue;
      const { type, lagMin } = e.dep;
      if (type === "FS") lower = Math.max(lower, lagShift(cal, pw.finish, lagMin));
      else if (type === "SS") lower = Math.max(lower, lagShift(cal, pw.start, lagMin));
      else if (type === "FF") finishLower = Math.max(finishLower, lagShift(cal, pw.finish, lagMin));
      else finishLower = Math.max(finishLower, lagShift(cal, pw.start, lagMin));
    }
    const depLower = lower;
    const depFinishLower = finishLower;
    const cd = t.constraintDate;
    if (cd !== null) {
      if (t.constraintType === "SNET") lower = Math.max(lower, cd);
      if (t.constraintType === "FNET") finishLower = Math.max(finishLower, cd);
    }

    let start = snapStart(cal, lower, dur);
    let r = finishFrom(t, cal, start, dur);
    if (finishLower > r.finish) {
      start = Math.max(start, snapStart(cal, cal.subtractWorking(finishLower, dur), dur));
      r = finishFrom(t, cal, start, dur);
    }

    const conflict = (msg: string) => cur.conflicts.push({ code: "CONSTRAINT_CONFLICT", taskId: id, message: msg });
    if (cd !== null) {
      switch (t.constraintType) {
        case "MSO": {
          const s = snapStart(cal, cd, dur);
          if (r.start > s && (depLower > s || depFinishLower > cal.addWorking(s, dur))) {
            conflict("Les dépendances repoussent la tâche après sa date « Doit commencer le »");
          }
          r = finishFrom(t, cal, s, dur);
          break;
        }
        case "MFO": {
          const f = dur > 0 ? cal.prevWorkingEnd(cd) : cd;
          const s = snapStart(cal, cal.subtractWorking(f, dur), dur);
          if (r.finish > f) conflict("Les dépendances repoussent la fin après la date « Doit finir le »");
          r = finishFrom(t, cal, s, dur);
          break;
        }
        case "SNLT":
          if (r.start > cd) {
            conflict("La tâche ne peut pas commencer avant sa date « Début au plus tard le »");
            r = finishFrom(t, cal, snapStart(cal, cal.subtractWorking(cd, 0), dur), dur);
          }
          break;
        case "FNLT":
          if (r.finish > cd) {
            conflict("La tâche ne peut pas finir avant sa date « Fin au plus tard le »");
            const f = dur > 0 ? cal.prevWorkingEnd(cd) : cd;
            r = finishFrom(t, cal, snapStart(cal, cal.subtractWorking(f, dur), dur), dur);
          }
          break;
        default:
          break;
      }
    }

    // Les dates réelles priment sur le calcul.
    if (t.actualStart !== null) {
      r = { start: t.actualStart, finish: t.actualFinish ?? finishFrom(t, cal, t.actualStart, dur).finish };
    } else if (t.actualFinish !== null) {
      r = { start: r.start, finish: t.actualFinish };
    }

    cur.start = cur.es = r.start;
    cur.finish = cur.ef = Math.max(r.start, r.finish);
    cur.dur = t.isMilestone ? 0 : cal.workingBetween(cur.start, cur.finish);
  }

  let projectFinish = projectStart;
  for (const id of order) {
    const f = w.get(id)!.finish;
    if (f !== null) projectFinish = Math.max(projectFinish, f);
  }

  // ---- Passe arrière -------------------------------------------------------------
  for (let i = order.length - 1; i >= 0; i--) {
    const id = order[i]!;
    const t = tasks.get(id)!;
    const cur = w.get(id)!;
    if (cur.start === null || cur.finish === null) continue;
    const cal = taskCal(t);
    let lf = projectFinish;
    let lsBound = INF;
    for (const e of outgoing.get(id) ?? []) {
      const sw = w.get(e.to)!;
      if (!e.dep) {
        // Lien de synthèse vers le parent : l'enfant hérite de la borne du parent.
        lf = Math.min(lf, sw.lfBound);
        continue;
      }
      if (sw.ls === null || sw.lf === null) continue;
      const scal = taskCal(tasks.get(e.to)!);
      const { type, lagMin } = e.dep;
      if (type === "FS") lf = Math.min(lf, lagUnshift(scal, sw.ls, lagMin));
      else if (type === "FF") lf = Math.min(lf, lagUnshift(scal, sw.lf, lagMin));
      else if (type === "SS") lsBound = Math.min(lsBound, lagUnshift(scal, sw.ls, lagMin));
      else lsBound = Math.min(lsBound, lagUnshift(scal, sw.lf, lagMin));
    }
    if (t.deadline !== null) lf = Math.min(lf, t.deadline);
    if (t.constraintDate !== null) {
      if (t.constraintType === "FNLT" || t.constraintType === "MFO") lf = Math.min(lf, t.constraintDate);
      if (t.constraintType === "SNLT" || t.constraintType === "MSO") lsBound = Math.min(lsBound, t.constraintDate);
    }
    if (lsBound !== INF) lf = Math.min(lf, cal.addWorking(lsBound, cur.dur));

    if (h.isSummary(id)) {
      cur.lfBound = lf;
      continue;
    }
    if (t.mode !== "MANUAL" && (t.constraintType === "MSO" || t.constraintType === "MFO")) {
      lf = Math.min(lf, cur.finish);
    }
    cur.lf = lf;
    cur.ls = cur.dur > 0 ? cal.subtractWorking(lf, cur.dur) : lf;
    cur.lfBound = lf;
  }

  // Le plus tard possible : on place la tâche sur ses dates au plus tard.
  for (const id of order) {
    const t = tasks.get(id)!;
    const cur = w.get(id)!;
    if (h.isSummary(id) || t.mode !== "AUTO" || t.constraintType !== "ALAP" || t.actualStart !== null) continue;
    if (cur.ls === null || cur.lf === null) continue;
    const cal = taskCal(t);
    const s = snapStart(cal, cur.ls, cur.dur);
    cur.start = s;
    cur.finish = cur.dur > 0 ? cal.addWorking(s, cur.dur) : s;
  }

  // ---- Récapitulatives : dates au plus tard et dates finales -----------------------
  for (const id of order) {
    if (!h.isSummary(id)) continue;
    const cur = w.get(id)!;
    let ls = INF;
    let lf = -INF;
    let s = INF;
    let f = -INF;
    for (const k of h.children.get(id) ?? []) {
      const kw = w.get(k.id)!;
      if (kw.ls !== null) ls = Math.min(ls, kw.ls);
      if (kw.lf !== null) lf = Math.max(lf, kw.lf);
      if (kw.start !== null) s = Math.min(s, kw.start);
      if (kw.finish !== null) f = Math.max(f, kw.finish);
    }
    if (ls !== INF) cur.ls = ls;
    if (lf !== -INF) cur.lf = lf;
    if (s !== INF) {
      cur.start = s;
      cur.finish = f;
      cur.dur = taskCal(tasks.get(id)!).workingBetween(s, f);
    }
  }

  // ---- Résultats -------------------------------------------------------------
  const results = new Map<string, TaskResult>();
  const leafTotals = new Map<string, { work: number; actual: number; cost: number; pctDur: number; dur: number }>();

  for (const id of h.outline) {
    const t = tasks.get(id)!;
    const cur = w.get(id)!;
    const cal = taskCal(t);
    const scheduled = !!isScheduled.get(id) && cur.start !== null;
    const asg = assignmentsByTask.get(id) ?? [];
    const work = asg.length > 0 ? asg.reduce((s, a) => s + a.workMin, 0) : (t.workMin ?? 0);
    const pct = Math.min(100, Math.max(0, t.percentComplete));
    // Travail réel : saisi sur les affectations s'il existe, sinon travail × % achevé (comme MS Project).
    const entered = asg.reduce((s, a) => s + (a.actualWorkMin ?? 0), 0);
    const actual = entered > 0 ? Math.min(work, entered) : Math.round((work * pct) / 100);
    let cost = t.fixedCost ?? 0;
    for (const a of asg) cost += ((resources.get(a.resourceId)?.costPerHour ?? 0) * a.workMin) / 60;
    leafTotals.set(id, { work, actual, cost, pctDur: cur.dur * pct, dur: cur.dur });

    let ts: number | null = null;
    let fs: number | null = null;
    if (scheduled && !h.isSummary(id) && cur.es !== null && cur.ef !== null && cur.ls !== null && cur.lf !== null) {
      ts = Math.min(cal.workingBetween(cur.es, cur.ls), cal.workingBetween(cur.ef, cur.lf));
      fs = ts;
      for (const e of outgoing.get(id) ?? []) {
        if (!e.dep) continue;
        const sw = w.get(e.to)!;
        if (sw.es === null || sw.ef === null) continue;
        const scal = taskCal(tasks.get(e.to)!);
        const { type, lagMin } = e.dep;
        const from = type === "FS" || type === "FF" ? cur.ef : cur.es;
        const to = type === "FS" || type === "SS" ? sw.es : sw.ef;
        fs = Math.min(fs, scal.workingBetween(lagShift(scal, from, lagMin), to));
      }
      if (ts >= 0) fs = Math.max(0, fs);
    }
    const done = pct >= 100 || t.actualFinish !== null;
    const critical = ts !== null && ts <= criticalSlack && !done;
    if (ts !== null && ts < 0) {
      cur.conflicts.push({ code: "NEGATIVE_SLACK", taskId: id, message: "Marge négative : la tâche ne respecte pas une échéance ou une contrainte" });
    }
    if (t.deadline !== null && cur.finish !== null && cur.finish > t.deadline) {
      cur.conflicts.push({ code: "DEADLINE_MISSED", taskId: id, message: "La fin prévue dépasse l'échéance" });
    }
    results.set(id, {
      id,
      wbs: h.wbs.get(id)!,
      outlineLevel: h.level.get(id)!,
      isSummary: h.isSummary(id),
      scheduled,
      start: scheduled ? cur.start : null,
      finish: scheduled ? cur.finish : null,
      durationMin: scheduled ? cur.dur : durationOf(t),
      earlyStart: cur.es,
      earlyFinish: cur.ef,
      lateStart: cur.ls,
      lateFinish: cur.lf,
      totalSlackMin: ts,
      freeSlackMin: fs,
      critical,
      nearCritical: !critical && ts !== null && ts <= nearCriticalSlack && !done,
      workMin: work,
      actualWorkMin: actual,
      remainingWorkMin: Math.max(0, work - actual),
      cost,
      percentComplete: pct,
      conflicts: cur.conflicts,
    });
  }

  // Agrégation des récapitulatives (des feuilles vers la racine).
  for (let i = h.outline.length - 1; i >= 0; i--) {
    const id = h.outline[i]!;
    if (!h.isSummary(id)) continue;
    const kids = h.children.get(id) ?? [];
    const agg = { work: 0, actual: 0, cost: tasks.get(id)!.fixedCost ?? 0, pctDur: 0, dur: 0 };
    let minTs: number | null = null;
    for (const k of kids) {
      const kt = leafTotals.get(k.id)!;
      agg.work += kt.work;
      agg.actual += kt.actual;
      agg.cost += kt.cost;
      agg.pctDur += kt.pctDur;
      agg.dur += kt.dur;
      const kr = results.get(k.id)!;
      if (kr.totalSlackMin !== null) minTs = minTs === null ? kr.totalSlackMin : Math.min(minTs, kr.totalSlackMin);
    }
    leafTotals.set(id, agg);
    const r = results.get(id)!;
    r.workMin = agg.work;
    r.actualWorkMin = agg.actual;
    r.remainingWorkMin = Math.max(0, agg.work - agg.actual);
    r.cost = agg.cost;
    r.percentComplete = agg.dur > 0 ? Math.round((agg.pctDur / agg.dur) * 10) / 10 : kids.length && kids.every((k) => results.get(k.id)!.percentComplete >= 100) ? 100 : 0;
    r.totalSlackMin = minTs;
    r.freeSlackMin = null;
    r.critical = minTs !== null && minTs <= criticalSlack && r.percentComplete < 100;
    r.nearCritical = !r.critical && minTs !== null && minTs <= nearCriticalSlack && r.percentComplete < 100;
  }

  for (const r of results.values()) conflicts.push(...r.conflicts);
  const criticalPath = h.outline
    .filter((id) => !h.isSummary(id) && results.get(id)!.critical)
    .sort((a, b) => (results.get(a)!.start ?? 0) - (results.get(b)!.start ?? 0));

  const t1 = now();
  return { tasks: results, projectStart, projectFinish, criticalPath, conflicts, outline: h.outline, durationMs: t1 - t0 };
}
