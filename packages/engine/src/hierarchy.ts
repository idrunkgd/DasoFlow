import type { EngineDependency, EngineTask } from "./types";

export interface Hierarchy {
  byId: Map<string, EngineTask>;
  children: Map<string | null, EngineTask[]>;
  /** Parcours en profondeur dans l'ordre d'affichage. */
  outline: string[];
  wbs: Map<string, string>;
  level: Map<string, number>;
  isSummary(id: string): boolean;
  ancestors(id: string): string[];
  leafDescendants(id: string): string[];
}

/**
 * Construit la hiérarchie et le code WBS (1, 1.1, 1.1.1…) à partir de parentId + order.
 * Les tâches dont le parent n'existe pas sont rattachées à la racine.
 */
export function buildHierarchy(tasks: EngineTask[]): Hierarchy {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const children = new Map<string | null, EngineTask[]>();
  for (const t of tasks) {
    const pid = t.parentId && byId.has(t.parentId) && t.parentId !== t.id ? t.parentId : null;
    const list = children.get(pid) ?? [];
    list.push(t);
    children.set(pid, list);
  }
  for (const list of children.values()) list.sort((a, b) => a.order - b.order || a.num - b.num);

  const outline: string[] = [];
  const wbs = new Map<string, string>();
  const level = new Map<string, number>();
  const visited = new Set<string>();
  const walk = (pid: string | null, prefix: string, depth: number) => {
    const list = children.get(pid) ?? [];
    list.forEach((t, i) => {
      if (visited.has(t.id)) return; // protection contre une hiérarchie circulaire
      visited.add(t.id);
      const code = prefix ? `${prefix}.${i + 1}` : String(i + 1);
      outline.push(t.id);
      wbs.set(t.id, code);
      level.set(t.id, depth);
      walk(t.id, code, depth + 1);
    });
  };
  walk(null, "", 1);

  const leafCache = new Map<string, string[]>();
  const leafDescendants = (id: string): string[] => {
    const hit = leafCache.get(id);
    if (hit) return hit;
    const kids = children.get(id) ?? [];
    const res = kids.length === 0 ? [id] : kids.flatMap((k) => leafDescendants(k.id));
    leafCache.set(id, res);
    return res;
  };

  return {
    byId,
    children,
    outline,
    wbs,
    level,
    isSummary: (id) => (children.get(id)?.length ?? 0) > 0,
    ancestors: (id) => {
      const out: string[] = [];
      let cur = byId.get(id)?.parentId ?? null;
      const seen = new Set<string>();
      while (cur && byId.has(cur) && !seen.has(cur)) {
        seen.add(cur);
        out.push(cur);
        cur = byId.get(cur)!.parentId;
      }
      return out;
    },
    leafDescendants,
  };
}

/**
 * Vérifie qu'une dépendance candidate ne crée pas de cycle, en tenant compte de la
 * hiérarchie (un lien vers sa propre tâche récapitulative est un cycle implicite).
 * Retourne le chemin du cycle (ids) ou null.
 */
export function findCycle(
  tasks: EngineTask[],
  dependencies: Pick<EngineDependency, "predecessorId" | "successorId">[],
  candidate?: Pick<EngineDependency, "predecessorId" | "successorId">,
): string[] | null {
  const h = buildHierarchy(tasks);
  const deps = candidate ? [...dependencies, candidate] : dependencies;
  const adj = new Map<string, string[]>();
  const add = (a: string, b: string) => {
    const l = adj.get(a) ?? [];
    l.push(b);
    adj.set(a, l);
  };
  // Liens de synthèse : une tâche enfant « alimente » sa récapitulative.
  for (const t of tasks) if (t.parentId && h.byId.has(t.parentId)) add(t.id, t.parentId);
  // Un lien vers une récapitulative s'applique à toutes ses feuilles.
  for (const d of deps) {
    if (d.predecessorId === d.successorId) return [d.predecessorId, d.successorId];
    for (const leaf of h.leafDescendants(d.successorId)) add(d.predecessorId, leaf);
  }
  const WHITE = 0;
  const GREY = 1;
  const BLACK = 2;
  const color = new Map<string, number>();
  const stack: string[] = [];
  let found: string[] | null = null;
  const dfs = (n: string): boolean => {
    color.set(n, GREY);
    stack.push(n);
    for (const m of adj.get(n) ?? []) {
      const c = color.get(m) ?? WHITE;
      if (c === GREY) {
        found = [...stack.slice(stack.indexOf(m)), m];
        return true;
      }
      if (c === WHITE && dfs(m)) return true;
    }
    stack.pop();
    color.set(n, BLACK);
    return false;
  };
  for (const n of adj.keys()) if ((color.get(n) ?? WHITE) === WHITE && dfs(n)) break;
  return found;
}
