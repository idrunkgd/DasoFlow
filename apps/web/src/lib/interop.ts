/**
 * Import / export : MS Project XML (MSPDI), CSV, OPML, FreeMind, XMind, JSON.
 * Fonctions pures (sans accès base) : testables et utilisables côté serveur.
 * Le format natif MPP n'est pas pris en charge (format binaire propriétaire) : exporter en XML depuis MS Project.
 */
import { XMLBuilder, XMLParser } from "fast-xml-parser";
import type { ConstraintType, DependencyType, TaskType } from "@dasoflow/engine";
import type { ProjectSnapshot, TaskDTO } from "./model";
import { newId, type Op } from "./ops";

// ---------------------------------------------------------------------------
// Structure intermédiaire d'import
// ---------------------------------------------------------------------------
export interface ImportedTask {
  key: string;
  parentKey: string | null;
  name: string;
  durationMin?: number;
  isMilestone?: boolean;
  start?: string | null;
  finish?: string | null;
  percentComplete?: number;
  mode?: "AUTO" | "MANUAL";
  type?: TaskType;
  effortDriven?: boolean;
  constraintType?: ConstraintType;
  constraintDate?: string | null;
  deadline?: string | null;
  workMin?: number;
  notes?: string;
}

export interface ImportedProject {
  name?: string;
  start?: string;
  tasks: ImportedTask[];
  links: { predKey: string; succKey: string; type: DependencyType; lagMin: number }[];
  resources: { key: string; name: string; maxUnits: number; costPerHour?: number; type?: "WORK" | "MATERIAL" }[];
  assignments: { taskKey: string; resourceKey: string; units: number; workMin?: number }[];
  warnings: string[];
}

const empty = (): ImportedProject => ({ tasks: [], links: [], resources: [], assignments: [], warnings: [] });

/**
 * Convertit un import en opérations, ajoutées à la fin du projet ou, avec `under`,
 * comme dernières sous-tâches d'une tâche existante (raccrochage dans le Mind Map).
 * `resourceIds` associe les clés de ressources importées aux identifiants DasoFlow.
 */
export function importToOps(snap: ProjectSnapshot, imp: ImportedProject, resourceIds: Map<string, string>, under: string | null = null): Op[] {
  const ids = new Map(imp.tasks.map((t) => [t.key, newId()]));
  const base = Math.max(0, ...snap.tasks.filter((t) => t.parentId === under).map((t) => t.order)) + 1;
  const ops: Op[] = [];
  const counters = new Map<string | null, number>();
  for (const t of imp.tasks) {
    const importedParent = t.parentKey ? (ids.get(t.parentKey) ?? null) : null;
    const parentId = importedParent ?? under;
    const n = (counters.get(importedParent) ?? 0) + 1;
    counters.set(importedParent, n);
    ops.push({
      op: "task.create",
      task: {
        id: ids.get(t.key)!,
        parentId,
        order: importedParent ? n : base + n,
        name: t.name.slice(0, 500) || "Sans nom",
        durationMin: t.isMilestone ? 0 : Math.max(0, Math.round(t.durationMin ?? 480)),
        durationEstimated: t.durationMin === undefined,
        isMilestone: !!t.isMilestone,
        percentComplete: t.percentComplete ?? 0,
        mode: t.mode ?? "AUTO",
        type: t.type ?? "FIXED_UNITS",
        effortDriven: t.type === "FIXED_WORK" ? true : (t.effortDriven ?? false),
        constraintType: t.constraintType ?? "ASAP",
        constraintDate: t.constraintDate ?? null,
        deadline: t.deadline ?? null,
        manualStart: t.mode === "MANUAL" ? (t.start ?? null) : null,
        manualFinish: t.mode === "MANUAL" ? (t.finish ?? null) : null,
        notes: t.notes ?? "",
        workMin: t.workMin ?? 0,
      },
    });
  }
  const parentKeys = new Set(imp.tasks.map((t) => t.parentKey).filter(Boolean));
  for (const a of imp.assignments) {
    const taskId = ids.get(a.taskKey);
    const resourceId = resourceIds.get(a.resourceKey);
    if (!taskId || !resourceId || parentKeys.has(a.taskKey)) continue;
    ops.push({ op: "assign.set", taskId, resourceId, units: a.units > 0 ? a.units : 1 });
  }
  // Travail total importé par tâche (après affectations) pour conserver les valeurs MS Project.
  for (const t of imp.tasks) {
    if (t.workMin && imp.assignments.some((a) => a.taskKey === t.key) && !parentKeys.has(t.key)) {
      ops.push({ op: "task.work", id: ids.get(t.key)!, field: "work", value: t.workMin });
    }
  }
  const seen = new Set<string>();
  for (const l of imp.links) {
    const p = ids.get(l.predKey);
    const s = ids.get(l.succKey);
    if (!p || !s || p === s || seen.has(`${p}|${s}`)) continue;
    seen.add(`${p}|${s}`);
    ops.push({ op: "dep.create", dep: { id: newId(), predecessorId: p, successorId: s, type: l.type, lagMin: l.lagMin } });
  }
  return ops;
}

// ---------------------------------------------------------------------------
// MS Project XML (MSPDI)
// ---------------------------------------------------------------------------
const MSP_CONSTRAINT: ConstraintType[] = ["ASAP", "ALAP", "MSO", "MFO", "SNET", "SNLT", "FNET", "FNLT"];
const MSP_LINK: DependencyType[] = ["FF", "FS", "SF", "SS"];
const MSP_TYPE: TaskType[] = ["FIXED_UNITS", "FIXED_DURATION", "FIXED_WORK"];

/** "PT40H0M0S" → minutes */
export function parseIsoDuration(s: string | undefined): number | undefined {
  if (!s) return undefined;
  const m = /^-?P(?:(\d+(?:\.\d+)?)D)?T?(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?$/.exec(String(s).trim());
  if (!m) return undefined;
  return Math.round(Number(m[1] ?? 0) * 480 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) + Number(m[4] ?? 0) / 60);
}
const isoDur = (min: number) => `PT${Math.floor(min / 60)}H${min % 60}M0S`;
const mspDate = (w: string | null) => (w ? `${w.slice(0, 16)}:00` : undefined);
const wallFromMsp = (s: unknown) => (typeof s === "string" && s.length >= 16 ? s.slice(0, 16) : null);
const arr = <T,>(x: T | T[] | undefined): T[] => (x === undefined ? [] : Array.isArray(x) ? x : [x]);

export function parseMspdi(xml: string): ImportedProject {
  const parser = new XMLParser({ ignoreAttributes: true, parseTagValue: false, processEntities: true, allowBooleanAttributes: false });
  const doc = parser.parse(xml) as { Project?: Record<string, unknown> };
  const p = doc.Project;
  if (!p) throw new Error("Fichier XML MS Project invalide (élément <Project> absent)");
  const out = empty();
  out.name = typeof p.Name === "string" ? p.Name : undefined;
  out.start = wallFromMsp(p.StartDate) ?? undefined;
  const tasks = arr((p.Tasks as { Task?: unknown })?.Task as Record<string, string>[] | undefined);
  const stack: { level: number; key: string }[] = [];
  for (const t of tasks) {
    const level = Number(t.OutlineLevel ?? 1);
    if (level === 0 || t.IsNull === "1") continue; // tâche projet (niveau 0)
    const key = String(t.UID);
    while (stack.length && stack[stack.length - 1]!.level >= level) stack.pop();
    const parentKey = stack[stack.length - 1]?.key ?? null;
    stack.push({ level, key });
    const ct = Number(t.ConstraintType ?? 0);
    out.tasks.push({
      key,
      parentKey,
      name: String(t.Name ?? ""),
      durationMin: parseIsoDuration(t.Duration),
      isMilestone: t.Milestone === "1",
      start: wallFromMsp(t.Start),
      finish: wallFromMsp(t.Finish),
      percentComplete: Number(t.PercentComplete ?? 0),
      mode: t.Manual === "1" ? "MANUAL" : "AUTO",
      type: MSP_TYPE[Number(t.Type ?? 0)] ?? "FIXED_UNITS",
      effortDriven: t.EffortDriven === "1",
      constraintType: MSP_CONSTRAINT[ct] ?? "ASAP",
      constraintDate: ct > 1 ? wallFromMsp(t.ConstraintDate) : null,
      deadline: wallFromMsp(t.Deadline),
      workMin: parseIsoDuration(t.Work),
      notes: typeof t.Notes === "string" ? t.Notes : undefined,
    });
    for (const l of arr((t as unknown as { PredecessorLink?: Record<string, string> | Record<string, string>[] }).PredecessorLink)) {
      // LinkLag est exprimé en dixièmes de minute.
      out.links.push({ predKey: String(l.PredecessorUID), succKey: key, type: MSP_LINK[Number(l.Type ?? 1)] ?? "FS", lagMin: Math.round(Number(l.LinkLag ?? 0) / 10) });
    }
  }
  for (const r of arr((p.Resources as { Resource?: unknown })?.Resource as Record<string, string>[] | undefined)) {
    if (!r.Name) continue;
    out.resources.push({ key: String(r.UID), name: String(r.Name), maxUnits: Number(r.MaxUnits ?? 1) || 1, costPerHour: r.StandardRate ? Number(r.StandardRate) : undefined, type: r.Type === "0" ? "MATERIAL" : "WORK" });
  }
  for (const a of arr((p.Assignments as { Assignment?: unknown })?.Assignment as Record<string, string>[] | undefined)) {
    if (!a.ResourceUID || a.ResourceUID === "-65535") continue;
    out.assignments.push({ taskKey: String(a.TaskUID), resourceKey: String(a.ResourceUID), units: Number(a.Units ?? 1), workMin: parseIsoDuration(a.Work) });
  }
  return out;
}

export function toMspdi(snap: ProjectSnapshot): string {
  const num = new Map(snap.tasks.map((t) => [t.id, t.num]));
  const usedRes = snap.resources.filter((r) => snap.assignments.some((a) => a.resourceId === r.id));
  const resUid = new Map(usedRes.map((r, i) => [r.id, i + 1]));
  const builder = new XMLBuilder({ format: true, suppressEmptyNode: true, ignoreAttributes: false });
  const doc = {
    "?xml": { "@_version": "1.0", "@_encoding": "UTF-8", "@_standalone": "yes" },
    Project: {
      "@_xmlns": "http://schemas.microsoft.com/project",
      SaveVersion: 14,
      Name: snap.project.name,
      Title: snap.project.name,
      StartDate: mspDate(snap.project.startDate),
      FinishDate: mspDate(snap.projectFinish),
      MinutesPerDay: 480,
      MinutesPerWeek: 2400,
      DaysPerMonth: 20,
      ScheduleFromStart: 1,
      Tasks: {
        Task: snap.tasks.map((t, i) => ({
          UID: t.num,
          ID: i + 1,
          Name: t.name,
          Manual: t.mode === "MANUAL" ? 1 : 0,
          Type: Math.max(0, MSP_TYPE.indexOf(t.type)),
          IsNull: 0,
          WBS: t.wbs,
          OutlineNumber: t.wbs,
          OutlineLevel: t.outlineLevel,
          Priority: t.priority,
          Start: mspDate(t.start),
          Finish: mspDate(t.finish),
          Duration: isoDur(t.isSummary ? t.computedDurationMin : t.durationMin),
          DurationFormat: 7,
          Work: isoDur(t.computedWorkMin),
          EffortDriven: t.effortDriven ? 1 : 0,
          Milestone: t.isMilestone ? 1 : 0,
          Summary: t.isSummary ? 1 : 0,
          Critical: t.critical ? 1 : 0,
          PercentComplete: Math.round(t.isSummary ? t.rolledPercent : t.percentComplete),
          ActualStart: mspDate(t.actualStart),
          ActualFinish: mspDate(t.actualFinish),
          ConstraintType: MSP_CONSTRAINT.indexOf(t.constraintType),
          ConstraintDate: mspDate(t.constraintDate),
          Deadline: mspDate(t.deadline),
          TotalSlack: t.totalSlackMin === null ? undefined : t.totalSlackMin * 10,
          FreeSlack: t.freeSlackMin === null ? undefined : t.freeSlackMin * 10,
          Notes: t.notes || undefined,
          PredecessorLink: snap.dependencies
            .filter((d) => d.successorId === t.id)
            .map((d) => ({ PredecessorUID: num.get(d.predecessorId), Type: MSP_LINK.indexOf(d.type), CrossProject: 0, LinkLag: d.lagMin * 10, LagFormat: 7 })),
        })),
      },
      Resources: {
        Resource: usedRes.map((r) => ({ UID: resUid.get(r.id), ID: resUid.get(r.id), Name: r.name, Type: r.type === "MATERIAL" ? 0 : 1, Initials: r.initials, MaxUnits: r.maxUnits.toFixed(2), StandardRate: r.costPerHour ?? 0 })),
      },
      Assignments: {
        Assignment: snap.assignments.map((a, i) => ({ UID: i + 1, TaskUID: num.get(a.taskId), ResourceUID: resUid.get(a.resourceId), Units: a.units.toFixed(2), Work: isoDur(a.workMin) })),
      },
    },
  };
  return builder.build(doc) as string;
}

// ---------------------------------------------------------------------------
// CSV (séparateur ;) — colonnes : ID;WBS;Nom;Durée (j);Début;Fin;Prédécesseurs;Ressources;% achevé;Jalon
// ---------------------------------------------------------------------------
const csvCell = (v: unknown) => {
  const s = v === null || v === undefined ? "" : String(v);
  return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function toCsv(snap: ProjectSnapshot, predecessorText: (id: string) => string, resourceText: (id: string) => string): string {
  const head = ["ID", "WBS", "Nom", "Niveau", "Durée (j)", "Travail (h)", "Début", "Fin", "Prédécesseurs", "Ressources", "% achevé", "Jalon", "Critique", "Marge totale (j)"];
  const rows = snap.tasks.map((t) => [
    t.num,
    t.wbs,
    t.name,
    t.outlineLevel,
    String(Math.round(((t.isSummary ? t.computedDurationMin : t.durationMin) / 480) * 100) / 100).replace(".", ","),
    String(Math.round((t.computedWorkMin / 60) * 10) / 10).replace(".", ","),
    t.start?.replace("T", " ") ?? "",
    t.finish?.replace("T", " ") ?? "",
    predecessorText(t.id),
    resourceText(t.id),
    Math.round(t.isSummary ? t.rolledPercent : t.percentComplete),
    t.isMilestone ? "Oui" : "",
    t.critical ? "Oui" : "",
    t.totalSlackMin === null ? "" : String(Math.round((t.totalSlackMin / 480) * 100) / 100).replace(".", ","),
  ]);
  return "﻿" + [head, ...rows].map((r) => r.map(csvCell).join(";")).join("\r\n");
}

export function parseCsvRows(text: string): string[][] {
  const src = text.replace(/^﻿/, "");
  const sep = (src.split(/\r?\n/)[0]?.match(/;/g)?.length ?? 0) >= (src.split(/\r?\n/)[0]?.match(/,/g)?.length ?? 0) ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let q = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (q) {
      if (c === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === sep) {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      if (row.some((x) => x.trim())) rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}

/** Import tabulaire (CSV ou feuille Excel) : hiérarchie par WBS ou niveau, liens par ID. */
export function parseTable(rows: string[][]): ImportedProject {
  const out = empty();
  const [head, ...body] = rows;
  if (!head) throw new Error("Fichier vide");
  const h = head.map((x) => x.trim().toLowerCase());
  const col = (...names: string[]) => h.findIndex((x) => names.some((n) => x.startsWith(n)));
  const cName = col("nom", "name", "tâche", "task");
  if (cName < 0) throw new Error("Colonne « Nom » introuvable");
  const cId = col("id", "n°", "num");
  const cWbs = col("wbs", "edt");
  const cLevel = col("niveau", "level", "outline");
  const cDur = col("durée", "duree", "duration");
  const cPred = col("prédécesseurs", "predecesseurs", "predecessors");
  const cPct = col("% achevé", "%", "percent", "avancement");
  const cMs = col("jalon", "milestone");
  const keyByWbs = new Map<string, string>();
  const keyById = new Map<string, string>();
  const stack: { level: number; key: string }[] = [];
  const pendingPreds: [string, string][] = [];
  body.forEach((r, i) => {
    const name = (r[cName] ?? "").trim();
    if (!name) return;
    const key = `r${i}`;
    const wbs = cWbs >= 0 ? (r[cWbs] ?? "").trim() : "";
    const level = cLevel >= 0 && r[cLevel] ? Number(r[cLevel]) || 1 : wbs ? wbs.split(".").length : 1;
    let parentKey: string | null = null;
    if (wbs && wbs.includes(".")) parentKey = keyByWbs.get(wbs.split(".").slice(0, -1).join(".")) ?? null;
    else {
      while (stack.length && stack[stack.length - 1]!.level >= level) stack.pop();
      parentKey = stack[stack.length - 1]?.key ?? null;
    }
    stack.push({ level, key });
    if (wbs) keyByWbs.set(wbs, key);
    if (cId >= 0 && r[cId]) keyById.set(r[cId]!.trim(), key);
    const durRaw = cDur >= 0 ? (r[cDur] ?? "").replace(",", ".").trim() : "";
    const dur = durRaw ? Number.parseFloat(durRaw) : NaN;
    const ms = cMs >= 0 && /^(oui|yes|1|true|x)$/i.test((r[cMs] ?? "").trim());
    out.tasks.push({
      key,
      parentKey,
      name,
      durationMin: Number.isFinite(dur) ? Math.round(dur * 480) : undefined,
      isMilestone: ms || (Number.isFinite(dur) && dur === 0),
      percentComplete: cPct >= 0 ? Math.min(100, Math.max(0, Number((r[cPct] ?? "0").replace("%", "").replace(",", ".")) || 0)) : 0,
    });
    if (cPred >= 0 && r[cPred]?.trim()) pendingPreds.push([key, r[cPred]!]);
  });
  for (const [succKey, text] of pendingPreds) {
    for (const tok of text.split(/[;,]/).map((x) => x.trim()).filter(Boolean)) {
      const m = /^(\d+)\s*(FS|SS|FF|SF|FD|DD|DF)?\s*([+-]\s*\d+(?:[.,]\d+)?)?/i.exec(tok);
      if (!m) {
        out.warnings.push(`Prédécesseur ignoré : ${tok}`);
        continue;
      }
      const predKey = keyById.get(m[1]!);
      if (!predKey) {
        out.warnings.push(`Prédécesseur introuvable : ${tok}`);
        continue;
      }
      const t = (m[2] ?? "FS").toUpperCase();
      const type = (({ FD: "FS", DD: "SS", DF: "SF" }) as Record<string, DependencyType>)[t] ?? (t as DependencyType);
      out.links.push({ predKey, succKey, type, lagMin: m[3] ? Math.round(Number(m[3].replace(/\s/g, "").replace(",", ".")) * 480) : 0 });
    }
  }
  return out;
}

/**
 * Texte collé (Excel, Word, notes, liste à puces) → tâches.
 *  - Avec une ligne d'en-tête contenant « Nom » (copie d'un tableau Excel) : mêmes colonnes que l'import Excel.
 *  - Sinon : une tâche par ligne ; la hiérarchie vient de l'indentation (tabulations, espaces)
 *    ou de la colonne Excel où se trouve le nom ; une cellule numérique après le nom = durée en jours.
 *  Les puces (-, *, •) et numérotations (1., 1), 1.2) en début de ligne sont retirées.
 */
export function parseOutlineText(text: string): ImportedProject {
  const lines = text.replace(/\r\n?/g, "\n").split("\n").filter((l) => l.trim());
  const out = empty();
  if (!lines.length) return out;
  const head = lines[0]!.split("\t").map((x) => x.trim().toLowerCase());
  if (lines[0]!.includes("\t") && head.some((h) => /^(nom|name|tâche|tache|task)\b/.test(h))) {
    return parseTable(lines.map((l) => l.split("\t").map((c) => c.trim())));
  }
  // Les tabulations de tête deviennent des cellules vides (colonne Excel = niveau) ;
  // les espaces de tête donnent un niveau supplémentaire (largeurs distinctes triées).
  const indentOf = (cell: string) => /^ */.exec(cell)![0].length;
  const parsed = lines.map((raw) => {
    const cells = raw.split("\t");
    const first = cells.findIndex((c) => c.trim() !== "");
    return { cells, first, spaces: first >= 0 ? indentOf(cells[first]!) : 0 };
  });
  const widths = [...new Set(parsed.map((p) => p.spaces))].sort((a, b) => a - b);
  const stack: { level: number; key: string }[] = [];
  parsed.forEach(({ cells, first: firstCell, spaces }, i) => {
    if (firstCell < 0) return;
    const level = 1 + firstCell + Math.max(0, widths.indexOf(spaces));
    const name = cells[firstCell]!.trim().replace(/^(?:[-*•–·]\s+|\d+(?:\.\d+)+\.?\s+|\d+[.)]\s+)+/, "").trim();
    if (!name) return;
    const next = cells.slice(firstCell + 1).find((c) => c.trim() !== "");
    const dur = next ? Number.parseFloat(next.replace(",", ".").replace(/\s*(j|jours?|d|days?)$/i, "")) : NaN;
    const key = `l${i}`;
    while (stack.length && stack[stack.length - 1]!.level >= level) stack.pop();
    const parentKey = stack[stack.length - 1]?.key ?? null;
    stack.push({ level, key });
    out.tasks.push({ key, parentKey, name, durationMin: Number.isFinite(dur) && dur >= 0 ? Math.round(dur * 480) : undefined, isMilestone: Number.isFinite(dur) && dur === 0 });
  });
  return out;
}

// ---------------------------------------------------------------------------
// OPML, FreeMind, XMind (structure hiérarchique uniquement)
// ---------------------------------------------------------------------------
export function toOpml(snap: ProjectSnapshot): string {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  const kids = (pid: string | null): TaskDTO[] => snap.tasks.filter((t) => t.parentId === pid).sort((a, b) => a.order - b.order);
  const walk = (pid: string | null, depth: number): string =>
    kids(pid)
      .map((t) => {
        const inner = walk(t.id, depth + 1);
        const pad = "  ".repeat(depth);
        const attrs = `text="${esc(t.name)}"${t.notes ? ` _note="${esc(t.notes)}"` : ""}`;
        return inner ? `${pad}<outline ${attrs}>\n${inner}\n${pad}</outline>` : `${pad}<outline ${attrs}/>`;
      })
      .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<opml version="2.0">\n<head><title>${esc(snap.project.name)}</title></head>\n<body>\n${walk(null, 1)}\n</body>\n</opml>\n`;
}

function fromTree(nodes: { name: string; note?: string; children: unknown[] }[]): ImportedProject {
  const out = empty();
  let i = 0;
  const walk = (list: { name: string; note?: string; children: unknown[] }[], parentKey: string | null) => {
    for (const n of list) {
      const key = `n${i++}`;
      out.tasks.push({ key, parentKey, name: n.name, notes: n.note });
      walk(n.children as typeof list, key);
    }
  };
  walk(nodes, null);
  return out;
}

export function parseOpml(xml: string): ImportedProject {
  const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@", parseTagValue: false });
  const doc = parser.parse(xml) as { opml?: { body?: { outline?: unknown } } };
  if (!doc.opml) throw new Error("Fichier OPML invalide");
  type O = { "@text"?: string; "@title"?: string; "@_note"?: string; outline?: O | O[] };
  const conv = (o: O | O[] | undefined): { name: string; note?: string; children: unknown[] }[] =>
    arr(o).map((x) => ({ name: String(x["@text"] ?? x["@title"] ?? ""), note: x["@_note"], children: conv(x.outline) }));
  return fromTree(conv(doc.opml.body?.outline as O | O[] | undefined));
}

export function parseFreeMind(xml: string): ImportedProject {
  const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@", parseTagValue: false });
  const doc = parser.parse(xml) as { map?: { node?: unknown } };
  if (!doc.map) throw new Error("Fichier FreeMind invalide");
  type N = { "@TEXT"?: string; node?: N | N[] };
  const conv = (o: N | N[] | undefined): { name: string; children: unknown[] }[] => arr(o).map((x) => ({ name: String(x["@TEXT"] ?? ""), children: conv(x.node) }));
  const root = arr(doc.map.node as N | N[])[0];
  const imp = fromTree(conv(root?.node));
  imp.name = root?.["@TEXT"];
  return imp;
}

export async function parseXmind(buf: ArrayBuffer): Promise<ImportedProject> {
  const JSZip = (await import("jszip")).default;
  const zip = await JSZip.loadAsync(buf);
  const content = zip.file("content.json");
  if (!content) throw new Error("Format XMind non exploitable : seul le format XMind Zen/2020+ (content.json) est pris en charge");
  type T = { title?: string; notes?: { plain?: { content?: string } }; children?: { attached?: T[] } };
  const sheets = JSON.parse(await content.async("string")) as { rootTopic?: T }[];
  const root = sheets[0]?.rootTopic;
  if (!root) throw new Error("Aucune feuille dans le fichier XMind");
  const conv = (list: T[] | undefined): { name: string; note?: string; children: unknown[] }[] =>
    (list ?? []).map((t) => ({ name: t.title ?? "", note: t.notes?.plain?.content, children: conv(t.children?.attached) }));
  const imp = fromTree(conv(root.children?.attached));
  imp.name = root.title;
  return imp;
}
