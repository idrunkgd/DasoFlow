"use client";

import { AlertTriangle, ChevronRight, Diamond, Filter, Layers, ListChecks, MessageSquare, Plus } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useUI } from "@/components/providers";
import { isLate } from "@/lib/client/fields";
import { orderAfter, useProject } from "@/lib/client/store";
import { newId, type Op } from "@/lib/ops";
import { levelName, type TaskDTO } from "@/lib/model";
import { cn, formatWall } from "@/lib/utils";

type GroupBy = "status" | "assignee" | "priority" | "package" | "parent";
/**
 * Cartes affichées : « tasks » = éléments à partir du niveau des tâches (structure du projet),
 * « leaves » = tous les éléments finaux, ou un niveau précis du WBS.
 */
type Level = "tasks" | "leaves" | number;
const plural = (w: string) => (/[sx]$/i.test(w) ? w : `${w}s`);

const PRIORITY_BANDS = [
  { key: "high", label: "Haute (≥ 700)", test: (p: number) => p >= 700, color: "#EF4444" },
  { key: "normal", label: "Normale (400–699)", test: (p: number) => p >= 400 && p < 700, color: "#3434E8" },
  { key: "low", label: "Basse (< 400)", test: (p: number) => p < 400, color: "#9394a6" },
];

/**
 * Kanban : glisser une carte change le statut (ou le responsable / la priorité / le lot),
 * jamais les dates — celles-ci restent pilotées par le moteur de planification.
 */
export function Kanban() {
  const { locale } = useUI();
  const snap = useProject((s) => s.snap)!;
  const dispatch = useProject((s) => s.dispatch);
  const openTask = useProject((s) => s.openTask);
  const filter = useProject((s) => s.filter);
  const setFilter = useProject((s) => s.setFilter);
  const canTrack = useProject((s) => s.caps.includes("track"));
  const canPlan = useProject((s) => s.caps.includes("plan"));
  const [groupBy, setGroupBy] = useState<GroupBy>("status");
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [onlyLate, setOnlyLate] = useState(false);
  const [labelFilter, setLabelFilter] = useState<string>("");
  const [level, setLevel] = useState<Level>("tasks");
  const structure = snap.project.structure;
  const [showMilestones, setShowMilestones] = useState(true);

  // Préférences d'affichage mémorisées par projet (navigateur).
  const prefKey = `df_kanban2_${snap.project.id}`;
  const prefsLoaded = useRef(false);
  useEffect(() => {
    prefsLoaded.current = false;
    try {
      const p = JSON.parse(localStorage.getItem(prefKey) ?? "{}") as { level?: Level; milestones?: boolean; groupBy?: GroupBy };
      setLevel(p.level ?? "tasks");
      if (p.milestones !== undefined) setShowMilestones(p.milestones);
      if (p.groupBy) setGroupBy(p.groupBy);
    } catch {
      /* ignore */
    }
    prefsLoaded.current = true;
  }, [prefKey]);
  useEffect(() => {
    if (!prefsLoaded.current) return;
    try {
      localStorage.setItem(prefKey, JSON.stringify({ level, milestones: showMilestones, groupBy }));
    } catch {
      /* ignore */
    }
  }, [prefKey, level, showMilestones, groupBy]);

  const maxLevel = useMemo(() => Math.max(1, ...snap.tasks.map((t) => t.outlineLevel)), [snap.tasks]);
  const byId = useMemo(() => new Map(snap.tasks.map((t) => [t.id, t])), [snap.tasks]);
  /** Nombre de commentaires par tâche (rafraîchi à l'ouverture et toutes les minutes). */
  const [commentCount, setCommentCount] = useState<Record<string, number>>({});
  useEffect(() => {
    const load = () =>
      fetch(`/api/projects/${snap.project.id}/comments?counts=1`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { counts: Record<string, number> } | null) => d && setCommentCount(d.counts))
        .catch(() => undefined);
    void load();
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, [snap.project.id]);
  /** Checklist par tâche : [cochés, total]. */
  const checkCount = useMemo(() => {
    const m = new Map<string, [number, number]>();
    for (const c of snap.checklist) {
      const v = m.get(c.taskId) ?? [0, 0];
      m.set(c.taskId, [v[0] + (c.done ? 1 : 0), v[1] + 1]);
    }
    return m;
  }, [snap.checklist]);
  /** Fil d'Ariane des niveaux supérieurs (ex. « WP2 › Livrable 2.1 »). */
  const pathOf = (t: TaskDTO) => {
    const names: string[] = [];
    let p = t.parentId ? byId.get(t.parentId) : undefined;
    while (p) {
      names.unshift(p.name);
      p = p.parentId ? byId.get(p.parentId) : undefined;
    }
    return names;
  };

  // Aucun élément au niveau des tâches pour l'instant : message d'aide (les niveaux supérieurs restent masqués).
  const noTaskLevel = level === "tasks" && !snap.tasks.some((t) => t.outlineLevel >= structure.taskLevel);
  const leaves = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return snap.tasks.filter(
      (t) =>
        (level === "tasks" ? !t.isSummary && t.outlineLevel >= structure.taskLevel : level === "leaves" ? !t.isSummary : t.outlineLevel === level) &&
        (showMilestones || !t.isMilestone) &&
        (!q || t.name.toLowerCase().includes(q)) &&
        (!onlyLate || isLate(t)) &&
        (!labelFilter || snap.taskLabels.some((l) => l.taskId === t.id && l.labelId === labelFilter)),
    );
  }, [snap.tasks, snap.taskLabels, filter, onlyLate, labelFilter, level, showMilestones, structure.taskLevel]);

  const topAncestor = useMemo(() => {
    const byId = new Map(snap.tasks.map((t) => [t.id, t]));
    const m = new Map<string, TaskDTO | null>();
    for (const t of snap.tasks) {
      let cur: TaskDTO | undefined = t;
      while (cur?.parentId) cur = byId.get(cur.parentId);
      m.set(t.id, cur && cur.id !== t.id ? cur : null);
    }
    return m;
  }, [snap.tasks]);

  const columns = useMemo(() => {
    if (groupBy === "status") {
      return [
        { key: "", label: "Sans statut", color: "#9394a6", tasks: leaves.filter((t) => !t.statusId) },
        ...snap.statuses.map((s) => ({ key: s.id, label: s.name, color: s.color, tasks: leaves.filter((t) => t.statusId === s.id) })),
      ];
    }
    if (groupBy === "assignee") {
      const unassigned = leaves.filter((t) => !snap.assignments.some((a) => a.taskId === t.id));
      return [
        { key: "", label: "Non affectées", color: "#9394a6", tasks: unassigned },
        ...snap.resources
          .filter((r) => r.active)
          .map((r) => ({ key: r.id, label: r.name, color: r.color, tasks: leaves.filter((t) => snap.assignments.some((a) => a.taskId === t.id && a.resourceId === r.id)) }))
          .filter((c) => c.tasks.length > 0),
      ];
    }
    if (groupBy === "parent") {
      // Une colonne par niveau supérieur direct (ex. par livrable), dans l'ordre du WBS.
      const parents = [...new Set(leaves.map((t) => t.parentId))]
        .map((id) => (id ? byId.get(id) ?? null : null))
        .sort((a, b) => (a?.wbs ?? "").localeCompare(b?.wbs ?? "", undefined, { numeric: true }));
      return parents.map((p) => ({ key: p?.id ?? "", label: p ? `${p.wbs} ${p.name}` : "Premier niveau", color: p ? "#3434E8" : "#9394a6", tasks: leaves.filter((t) => t.parentId === (p?.id ?? null)) }));
    }
    if (groupBy === "priority") return PRIORITY_BANDS.map((b) => ({ key: b.key, label: b.label, color: b.color, tasks: leaves.filter((t) => b.test(t.priority)) }));
    const tops = snap.tasks.filter((t) => !t.parentId && t.isSummary);
    return [
      { key: "", label: "Hors lot", color: "#9394a6", tasks: leaves.filter((t) => !topAncestor.get(t.id)) },
      ...tops.map((p) => ({ key: p.id, label: `${p.wbs} ${p.name}`, color: "#3434E8", tasks: leaves.filter((t) => topAncestor.get(t.id)?.id === p.id) })),
    ].filter((c) => c.key === "" ? c.tasks.length > 0 : true);
  }, [groupBy, leaves, snap, topAncestor, byId]);

  // ── Création de tâches depuis une colonne ──────────────────────────────
  const [adding, setAdding] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [lastParent, setLastParent] = useState<string>("");
  /** Niveau où se créent les cartes : celui des tâches, ou le niveau affiché s'il est choisi explicitement. */
  const createLevel = typeof level === "number" ? level : structure.taskLevel;
  /** Éléments sous lesquels une nouvelle carte peut être créée (niveau juste au-dessus), dans l'ordre du WBS. */
  const parentChoices = (colKey: string): TaskDTO[] => {
    if (createLevel <= 1) return [];
    let list = snap.tasks.filter((t) => t.outlineLevel === createLevel - 1);
    if (groupBy === "package" && colKey) list = list.filter((t) => t.id === colKey || topAncestor.get(t.id)?.id === colKey);
    return list.sort((a, b) => a.wbs.localeCompare(b.wbs, undefined, { numeric: true }));
  };
  const parentFor = (colKey: string): string | null => {
    if (groupBy === "parent") return colKey || null;
    const choices = parentChoices(colKey);
    if (!choices.length) return groupBy === "package" && colKey ? colKey : null;
    return choices.find((c) => c.id === lastParent)?.id ?? choices[0]!.id;
  };
  const createIn = (colKey: string) => {
    const name = newName.trim();
    if (!name) return;
    const parentId = parentFor(colKey);
    const id = newId();
    const fields: Partial<TaskDTO> = { name, durationMin: 480 };
    if (groupBy === "status") fields.statusId = colKey || null;
    if (groupBy === "priority") fields.priority = colKey === "high" ? 800 : colKey === "normal" ? 500 : 200;
    const ops: Op[] = [{ op: "task.create", task: { id, parentId, order: orderAfter(snap, parentId, null), ...fields } }];
    if (groupBy === "assignee" && colKey) ops.push({ op: "assign.set", taskId: id, resourceId: colKey, units: 1 });
    if (dispatch(ops, { label: "Nouvelle tâche" })) setNewName("");
  };

  const drop = (colKey: string) => {
    const t = snap.tasks.find((x) => x.id === dragId);
    setDragId(null);
    setOver(null);
    if (!t) return;
    if (groupBy === "status") {
      if ((t.statusId ?? "") === colKey || !canTrack) return;
      // Le statut ne modifie jamais les dates ; l'avancement suit (voir lib/status-sync).
      const patch: Partial<TaskDTO> = { statusId: colKey || null };
      dispatch([{ op: "task.update", id: t.id, patch }], { label: "Changer le statut" });
    } else if (groupBy === "priority" && canPlan) {
      const value = colKey === "high" ? 800 : colKey === "normal" ? 500 : 200;
      if (!PRIORITY_BANDS.find((b) => b.key === colKey)!.test(t.priority)) dispatch([{ op: "task.update", id: t.id, patch: { priority: value } }]);
    } else if (groupBy === "assignee" && canPlan) {
      const cur = snap.assignments.filter((a) => a.taskId === t.id);
      if (colKey && cur.some((a) => a.resourceId === colKey)) return;
      const ops = [
        ...cur.map((a) => ({ op: "assign.remove" as const, taskId: t.id, resourceId: a.resourceId })),
        ...(colKey ? [{ op: "assign.set" as const, taskId: t.id, resourceId: colKey, units: 1 }] : []),
      ];
      if (ops.length) dispatch(ops, { label: "Réaffecter" });
    }
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="view-toolbar shrink-0 flex items-center gap-1 px-2 border-b border-line bg-surface overflow-x-auto scroll-thin">
        <span className="text-[11.5px] text-muted mr-1 whitespace-nowrap">Regrouper par</span>
        <div className="flex items-center rounded-[var(--radius)] border border-line p-0.5 gap-0.5">
          {(
            [
              ["status", "Statut"],
              ["assignee", "Responsable"],
              ["priority", "Priorité"],
              ["package", "Lot"],
              ["parent", "Niveau supérieur"],
            ] as const
          ).map(([k, l]) => (
            <button key={k} aria-pressed={groupBy === k} className={cn("btn h-6 px-2 text-[11.5px] whitespace-nowrap", groupBy === k ? "bg-brand-soft text-brand" : "text-fg-2 hover:bg-surface-2")} onClick={() => setGroupBy(k)}>
              {l}
            </button>
          ))}
        </div>
        <div className="w-px h-5 bg-line mx-1" />
        <label className="flex items-center gap-1 text-[11.5px] text-muted" title="Choisissez quels éléments du WBS apparaissent comme cartes">
          <Layers className="size-3.5" />
          <span className="sr-only">Cartes affichées</span>
          <select
            className="input h-7 w-[200px] text-fg"
            aria-label="Cartes affichées"
            value={String(level)}
            onChange={(e) => setLevel(e.target.value === "leaves" || e.target.value === "tasks" ? e.target.value : Number(e.target.value))}
          >
            <option value="tasks">
              {plural(levelName(structure, structure.taskLevel))}
              {structure.levels.length > structure.taskLevel ? ` et ${plural(levelName(structure, structure.taskLevel + 1)).toLowerCase()}` : ""}
            </option>
            {Array.from({ length: Math.max(maxLevel, structure.levels.length) }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                {plural(levelName(structure, n))} uniquement (niv. {n})
              </option>
            ))}
            <option value="leaves">Tous les éléments finaux</option>
          </select>
        </label>
        <button className="btn-ghost" data-active={showMilestones} aria-pressed={showMilestones} onClick={() => setShowMilestones((v) => !v)} title={showMilestones ? "Masquer les jalons" : "Afficher les jalons"}>
          <Diamond className="size-3" fill={showMilestones ? "currentColor" : "none"} /> Jalons
        </button>
        <div className="w-px h-5 bg-line mx-1" />
        <div className="relative">
          <Filter className="size-3.5 absolute left-2 top-1/2 -translate-y-1/2 text-muted" />
          <input className="input h-7 w-[180px] pl-7" placeholder="Filtrer" value={filter} onChange={(e) => setFilter(e.target.value)} />
        </div>
        <select className="input h-7 w-[140px]" value={labelFilter} onChange={(e) => setLabelFilter(e.target.value)}>
          <option value="">Toutes étiquettes</option>
          {snap.labels.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
        <button className="btn-ghost" onClick={() => setOnlyLate((v) => !v)}>
          <AlertTriangle className={cn("size-3.5", onlyLate && "text-warning")} /> En retard
        </button>
        <span className="ml-auto text-[11px] text-muted whitespace-nowrap">{leaves.length} cartes</span>
      </div>
      {noTaskLevel && (
        <div className="mx-3 mt-3 rounded-md border border-line bg-surface p-3 text-[12.5px] flex items-center gap-3 flex-wrap" role="status">
          <span>
            Aucune <b>{levelName(structure, structure.taskLevel).toLowerCase()}</b> (niveau {structure.taskLevel}) pour l&apos;instant : créez-les sous vos {plural(levelName(structure, structure.taskLevel - 1) || "éléments").toLowerCase()} dans le Mind Map (sélection puis <span className="kbd">Tab</span>).
          </span>
          {structure.taskLevel > 1 && (
            <button className="btn-outline ml-auto" onClick={() => setLevel(structure.taskLevel - 1)}>
              Afficher les {plural(levelName(structure, structure.taskLevel - 1)).toLowerCase()}
            </button>
          )}
        </div>
      )}
      <div className="flex-1 min-h-0 overflow-x-auto scroll-thin">
        <div className="h-full flex gap-3 p-3 min-w-max">
          {columns.map((c) => (
            <div
              key={c.key || "none"}
              className={cn("w-[272px] shrink-0 flex flex-col rounded-[var(--radius)] bg-surface-2/70 border border-transparent", over === c.key && "border-[var(--brand)] bg-brand-soft")}
              onDragOver={(e) => {
                e.preventDefault();
                setOver(c.key);
              }}
              onDragLeave={() => setOver((o) => (o === c.key ? null : o))}
              onDrop={() => drop(c.key)}
            >
              <div className="h-9 px-2.5 flex items-center gap-2">
                <span className="size-2 rounded-full" style={{ background: c.color }} />
                <span className="font-semibold text-[12.5px] truncate">{c.label}</span>
                <span className="text-muted text-[11px] ml-auto">{c.tasks.length}</span>
              </div>
              <div className="flex-1 overflow-y-auto scroll-thin px-2 pb-2 space-y-1.5">
                {c.tasks.map((t) => {
                  const who = snap.assignments.filter((a) => a.taskId === t.id).map((a) => snap.resources.find((r) => r.id === a.resourceId)!);
                  const late = isLate(t);
                  return (
                    <div
                      key={t.id}
                      draggable={canTrack}
                      onDragStart={() => setDragId(t.id)}
                      onDragEnd={() => setDragId(null)}
                      onClick={() => openTask(t.id)}
                      className={cn("panel p-2 cursor-pointer hover:border-line-strong transition-colors", dragId === t.id && "opacity-40", t.critical && "border-l-2 border-l-[var(--bar-critical)]")}
                    >
                      {groupBy !== "parent" && t.parentId && (
                        <div className="flex items-center gap-0.5 text-[10.5px] text-muted mb-0.5 min-w-0" title={pathOf(t).join(" › ")}>
                          {pathOf(t).slice(-2).map((n, i, arr) => (
                            <span key={i} className="flex items-center gap-0.5 min-w-0">
                              <span className="truncate max-w-[120px]">{n}</span>
                              {i < arr.length - 1 && <ChevronRight className="size-2.5 shrink-0" />}
                            </span>
                          ))}
                        </div>
                      )}
                      <div className="flex items-start gap-1.5">
                        {t.isMilestone && <Diamond className="size-3 mt-0.5 shrink-0" fill="currentColor" />}
                        <span className="font-medium leading-snug flex-1">{t.name}</span>
                        <span className="font-mono text-[10px] text-muted">{t.wbs}</span>
                      </div>
                      <div className="flex flex-wrap gap-1 mt-1">
                        {snap.taskLabels
                          .filter((l) => l.taskId === t.id)
                          .map((l) => snap.labels.find((x) => x.id === l.labelId)!)
                          .map((l) => (
                            <span key={l.id} className="chip text-white text-[10px] h-4" style={{ background: l.color }}>
                              {l.name}
                            </span>
                          ))}
                      </div>
                      <div className="flex items-center gap-1.5 mt-1.5 text-[11px] text-muted">
                        <span className={cn("tabular", late && "text-warning font-medium")}>
                          {late && <AlertTriangle className="size-3 inline mr-0.5 -mt-0.5" />}
                          {formatWall(t.finish, false, locale)}
                        </span>
                        <span className="tabular">· {Math.round(t.isSummary ? t.rolledPercent : t.percentComplete)} %</span>
                        {commentCount[t.id] ? (
                          <span className="tabular inline-flex items-center gap-0.5" title="Commentaires">
                            · <MessageSquare className="size-3" /> {commentCount[t.id]}
                          </span>
                        ) : null}
                        {checkCount.get(t.id) && (
                          <span className={cn("tabular inline-flex items-center gap-0.5", checkCount.get(t.id)![0] === checkCount.get(t.id)![1] && "text-success")} title="Checklist">
                            · <ListChecks className="size-3" /> {checkCount.get(t.id)![0]}/{checkCount.get(t.id)![1]}
                          </span>
                        )}
                        <span className="ml-auto flex -space-x-1">
                          {who.slice(0, 3).map((r) => (
                            <span key={r.id} title={r.name} className="size-5 rounded-full grid place-items-center text-[8.5px] font-semibold text-white ring-2 ring-[var(--surface)]" style={{ background: r.color }}>
                              {r.initials}
                            </span>
                          ))}
                        </span>
                      </div>
                      {t.percentComplete > 0 && (
                        <div className="h-1 mt-1.5 rounded-full bg-surface-3 overflow-hidden">
                          <div className="h-full bg-brand" style={{ width: `${t.percentComplete}%` }} />
                        </div>
                      )}
                    </div>
                  );
                })}
                {canPlan &&
                  (adding === c.key ? (
                    <form
                      className="panel p-2 space-y-1.5"
                      data-testid="kanban-new-task"
                      onSubmit={(e) => {
                        e.preventDefault();
                        createIn(c.key);
                      }}
                    >
                      <input
                        autoFocus
                        className="input h-8 w-full"
                        placeholder="Nom de la tâche"
                        aria-label="Nom de la nouvelle tâche"
                        value={newName}
                        onChange={(e) => setNewName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Escape") {
                            setAdding(null);
                            setNewName("");
                          }
                        }}
                      />
                      {groupBy !== "parent" && parentChoices(c.key).length > 1 && (
                        <label className="flex items-center gap-1.5 text-[11px] text-muted">
                          Sous
                          <select className="input h-7 flex-1 min-w-0 text-fg" aria-label="Élément parent" value={parentFor(c.key) ?? ""} onChange={(e) => setLastParent(e.target.value)}>
                            {parentChoices(c.key).map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.wbs} {p.name}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                      <div className="flex items-center gap-1.5">
                        <button type="submit" className="btn-primary h-7 px-2.5 text-[12px]" disabled={!newName.trim()}>
                          Ajouter
                        </button>
                        <button
                          type="button"
                          className="btn-ghost h-7"
                          onClick={() => {
                            setAdding(null);
                            setNewName("");
                          }}
                        >
                          Fermer
                        </button>
                        <span className="ml-auto text-[10.5px] text-muted">Entrée pour enchaîner</span>
                      </div>
                    </form>
                  ) : (
                    <button
                      className="w-full h-8 flex items-center gap-1.5 px-2 rounded-[var(--radius)] text-[12px] text-muted hover:text-fg hover:bg-surface"
                      onClick={() => {
                        setAdding(c.key);
                        setNewName("");
                      }}
                    >
                      <Plus className="size-3.5" /> Ajouter une tâche
                    </button>
                  ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
