/**
 * Mise en page des slides du rapport de statut, en primitives positionnées sur une page 1280 × 720 px (16:9).
 * Les mêmes primitives alimentent l'aperçu HTML, l'export PDF et l'export PowerPoint (1 px = 1/96 pouce),
 * ce qui garantit un rendu identique partout.
 */
import { parseLocal } from "@dasoflow/engine";
import { RAG_COLOR, RAG_LABEL, type Rag, type ReportData, type ReportOptions, type TaskRow, type WorkpackageReport } from "@/lib/report";

export const SLIDE_W = 1280;
export const SLIDE_H = 720;

export const C = {
  ink: "#202037",
  brand: "#3434E8",
  brandSoft: "#D6D6FA",
  muted: "#6B6B85",
  line: "#E3E3EC",
  soft: "#F6F6F9",
  head: "#EEEEF5",
  track: "#E8E8F0",
  white: "#FFFFFF",
  red: "#E5484D",
  amber: "#D97706",
  green: "#0E9F6E",
};

export type Cell = string | { text: string; color?: string; bold?: boolean; fill?: string };
export type Prim =
  | { t: "rect"; x: number; y: number; w: number; h: number; fill?: string; line?: string; radius?: number }
  | { t: "ellipse"; x: number; y: number; w: number; h: number; fill: string }
  | { t: "diamond"; x: number; y: number; w: number; h: number; fill: string }
  | { t: "line"; x1: number; y1: number; x2: number; y2: number; color: string; width?: number; dash?: boolean }
  | {
      t: "text";
      x: number;
      y: number;
      w: number;
      h: number;
      text: string;
      size: number;
      color?: string;
      bold?: boolean;
      italic?: boolean;
      align?: "left" | "center" | "right";
      valign?: "top" | "middle" | "bottom";
    }
  | { t: "table"; x: number; y: number; cols: { label: string; w: number; align?: "left" | "center" | "right" }[]; rows: Cell[][]; rowH: number; size: number };

export interface Slide {
  key: string;
  title: string;
  prims: Prim[];
  /** Fond sombre (page de titre). */
  dark?: boolean;
}

// ---------------------------------------------------------------- outils
const MONTHS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
export function fmtDate(d: string | null | undefined): string {
  if (!d) return "—";
  const [y, m, dd] = d.slice(0, 10).split("-");
  return `${dd}/${m}/${y!.slice(2)}`;
}
export function longDate(d: string): string {
  const [y, m, dd] = d.split("-").map(Number) as [number, number, number];
  return new Date(y, m - 1, dd).toLocaleDateString("fr-BE", { day: "numeric", month: "long", year: "numeric" });
}
function money(v: number | null | undefined, currency: string, compact = false) {
  if (v === null || v === undefined) return "—";
  return new Intl.NumberFormat("fr-BE", { style: "currency", currency, maximumFractionDigits: compact && Math.abs(v) >= 10_000 ? 1 : 0, notation: compact && Math.abs(v) >= 10_000 ? "compact" : "standard" }).format(v);
}
/** Coupe un texte au nombre de caractères donné (les boîtes ont une taille fixe). */
export function clip(s: string, n: number) {
  const t = (s ?? "").replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, Math.max(1, n - 1)).trimEnd()}…` : t;
}
/** Nombre de caractères tenant dans une largeur donnée (estimation prudente). */
const fit = (w: number, size: number) => Math.max(4, Math.floor(w / (size * 0.55)));
const pct = (v: number) => `${Math.round(v)} %`;
const variance = (v: number | null) => (v === null ? "pas de baseline" : v === 0 ? "conforme à la baseline" : `${v > 0 ? "+" : ""}${v} j vs baseline`);

function header(title: string, subtitle: string, rag?: Rag): Prim[] {
  const p: Prim[] = [
    { t: "rect", x: 40, y: 26, w: 36, h: 5, fill: C.brand },
    { t: "text", x: 40, y: 36, w: rag ? 960 : 1200, h: 40, text: clip(title, rag ? 62 : 78), size: 28, bold: true, color: C.ink, valign: "middle" },
    { t: "text", x: 40, y: 76, w: 1200, h: 20, text: clip(subtitle, 150), size: 14, color: C.muted, valign: "middle" },
  ];
  if (rag) p.push(...ragPill(rag, 1240, 40, "right"));
  return p;
}

function ragPill(rag: Rag, x: number, y: number, anchor: "left" | "right" = "left"): Prim[] {
  const label = `Météo : ${RAG_LABEL[rag]}`;
  const w = 32 + label.length * 8.2;
  const x0 = anchor === "right" ? x - w : x;
  return [
    { t: "rect", x: x0, y, w, h: 30, fill: C.white, line: RAG_COLOR[rag], radius: 15 },
    { t: "ellipse", x: x0 + 11, y: y + 9, w: 12, h: 12, fill: RAG_COLOR[rag] },
    { t: "text", x: x0 + 28, y, w: w - 32, h: 30, text: label, size: 13, bold: true, color: C.ink, valign: "middle" },
  ];
}

function tile(x: number, y: number, w: number, h: number, label: string, value: string, sub: string, tone?: string): Prim[] {
  return [
    { t: "rect", x, y, w, h, fill: C.soft, radius: 8 },
    { t: "text", x: x + 14, y: y + 10, w: w - 28, h: 18, text: label, size: 12, color: C.muted, valign: "middle" },
    { t: "text", x: x + 14, y: y + 30, w: w - 28, h: 34, text: clip(value, fit(w - 28, 24)), size: 24, bold: true, color: tone ?? C.ink, valign: "middle" },
    { t: "text", x: x + 14, y: y + h - 28, w: w - 28, h: 18, text: clip(sub, fit(w - 28, 11.5)), size: 11.5, color: C.muted, valign: "middle" },
  ];
}

function sectionLabel(x: number, y: number, w: number, text: string): Prim {
  return { t: "text", x, y, w, h: 22, text, size: 15, bold: true, color: C.ink, valign: "middle" };
}

function progressBar(x: number, y: number, w: number, h: number, value: number, expected: number | null, color = C.brand): Prim[] {
  const p: Prim[] = [{ t: "rect", x, y, w, h, fill: C.track, radius: h / 2 }];
  const v = Math.max(0, Math.min(100, value));
  if (v > 0) p.push({ t: "rect", x, y, w: Math.max(h, (w * v) / 100), h, fill: color, radius: h / 2 });
  if (expected !== null) {
    const ex = x + (w * Math.max(0, Math.min(100, expected))) / 100;
    p.push({ t: "line", x1: ex, y1: y - 5, x2: ex, y2: y + h + 5, color: C.ink, width: 2 });
  }
  return p;
}

/** Bloc de texte multi-lignes : les retours à la ligne sont conservés, le tout est coupé pour tenir dans la boîte. */
function textBlock(x: number, y: number, w: number, h: number, text: string, size = 12.5, color: string = C.ink): Prim {
  const perLine = fit(w, size);
  const maxLines = Math.max(1, Math.floor(h / (size * 1.3)));
  const out: string[] = [];
  let used = 0;
  for (const raw of (text || "").split("\n")) {
    const line = raw.replace(/[ \t]+/g, " ").trimEnd();
    const need = Math.max(1, Math.ceil(line.length / perLine));
    if (used + need > maxLines) {
      const room = maxLines - used;
      if (room > 0) out.push(clip(line, room * perLine));
      else if (out.length) out[out.length - 1] = clip(out[out.length - 1]!, Math.max(4, out[out.length - 1]!.length - 1));
      break;
    }
    out.push(line);
    used += need;
  }
  const body = out.join("\n").trim();
  return { t: "text", x, y, w, h, text: body || "—", size, color: body ? color : C.muted, valign: "top" };
}

// ---------------------------------------------------------------- slides
function titleSlide(d: ReportData): Slide {
  const g = d.global;
  const sub = [d.project.code, d.project.client].filter(Boolean).join(" · ");
  return {
    key: "title",
    title: "Page de titre",
    dark: true,
    prims: [
      { t: "rect", x: 0, y: 0, w: SLIDE_W, h: SLIDE_H, fill: C.ink },
      { t: "rect", x: 0, y: 0, w: 14, h: SLIDE_H, fill: C.brand },
      { t: "text", x: 90, y: 170, w: 1100, h: 24, text: "RAPPORT DE STATUT", size: 15, bold: true, color: "#A9A9FF" },
      { t: "text", x: 90, y: 200, w: 1100, h: 130, text: clip(d.project.name, 70), size: 46, bold: true, color: C.white, valign: "top" },
      { t: "text", x: 90, y: 340, w: 1100, h: 26, text: sub, size: 18, color: "#C8C9D5" },
      { t: "text", x: 90, y: 380, w: 1100, h: 26, text: `Situation au ${longDate(d.date)}`, size: 18, color: C.white },
      { t: "text", x: 90, y: 412, w: 1100, h: 24, text: d.project.manager ? `Chef de projet : ${d.project.manager}` : "", size: 15, color: "#C8C9D5" },
      { t: "ellipse", x: 90, y: 516, w: 22, h: 22, fill: RAG_COLOR[g.rag] },
      { t: "text", x: 124, y: 510, w: 800, h: 34, text: `Météo globale : ${RAG_LABEL[g.rag]}`, size: 22, bold: true, color: C.white, valign: "middle" },
      { t: "text", x: 124, y: 548, w: 1000, h: 44, text: clip(g.reasons.join(" · "), 200), size: 14, color: "#C8C9D5", valign: "top" },
      { t: "text", x: 1000, y: 664, w: 240, h: 20, text: "DasoFlow", size: 13, bold: true, color: "#8B8BA7", align: "right" },
    ],
  };
}

function summarySlide(d: ReportData): Slide {
  const g = d.global;
  const cur = d.project.currency;
  const p = d.purchases;
  const prims: Prim[] = [...header("Synthèse du projet", `Situation au ${fmtDate(d.date)} · ${g.total} tâches · fin prévue ${fmtDate(g.finish)}`, g.rag)];
  const tiles: [string, string, string, string | undefined][] = [
    ["Avancement", pct(g.progress), `attendu à date : ${pct(g.expected)}`, g.progress + 5 < g.expected ? C.amber : undefined],
    ["Fin prévisionnelle", fmtDate(g.finish), variance(g.varianceDays), g.varianceDays && g.varianceDays > 0 ? C.red : undefined],
    ["Tâches terminées", `${g.done} / ${g.total}`, g.total ? `${pct((g.done / g.total) * 100)} des tâches` : "", undefined],
    ["En retard", String(g.late), g.lateCritical ? `dont ${g.lateCritical} critique${g.lateCritical > 1 ? "s" : ""}` : "aucune critique", g.late ? (g.lateCritical ? C.red : C.amber) : undefined],
    ["Points bloquants", String(g.blocked), g.blocked ? "à lever" : "aucun", g.blocked ? C.red : undefined],
    p.total || p.budget !== null
      ? ["Achats", money(p.total, cur, true), p.budget !== null ? `sur ${money(p.budget, cur, true)} de budget` : `engagé : ${money(p.committed, cur, true)}`, p.overBudget ? C.red : undefined]
      : ["Coût planifié", money(d.cost.cost, cur, true), d.cost.budget !== null ? `budget : ${money(d.cost.budget, cur, true)}` : "ressources + coûts fixes", d.cost.budget !== null && d.cost.cost > d.cost.budget ? C.red : undefined],
  ];
  tiles.forEach(([l, v, s, tone], i) => prims.push(...tile(40 + i * 202, 110, 190, 104, l, v, s, tone)));

  // Avancement par workpackage
  prims.push(sectionLabel(40, 236, 760, `Avancement par ${d.project.levelName.toLowerCase()}`));
  const wps = d.allWorkpackages;
  if (!wps.length) {
    prims.push({ t: "text", x: 40, y: 270, w: 760, h: 24, text: "Le projet n'est pas découpé en workpackages.", size: 13, italic: true, color: C.muted });
  } else {
    const max = 9;
    const rowH = Math.min(42, 380 / Math.min(max, wps.length));
    wps.slice(0, max).forEach((w, i) => {
      const y = 272 + i * rowH;
      prims.push(
        { t: "ellipse", x: 40, y: y + rowH / 2 - 6, w: 12, h: 12, fill: RAG_COLOR[w.rag] },
        { t: "text", x: 60, y, w: 300, h: rowH, text: clip(`${w.wbs} ${w.name}`, 40), size: 13, color: C.ink, valign: "middle" },
        ...progressBar(372, y + rowH / 2 - 6, 290, 12, w.progress, w.expected),
        { t: "text", x: 670, y, w: 56, h: rowH, text: pct(w.progress), size: 13, bold: true, color: C.ink, align: "right", valign: "middle" },
        { t: "text", x: 732, y, w: 80, h: rowH, text: fmtDate(w.finish), size: 12, color: w.varianceDays && w.varianceDays > 0 ? C.red : C.muted, align: "right", valign: "middle" },
      );
    });
    const bottom = 272 + Math.min(max, wps.length) * rowH + 6;
    prims.push({
      t: "text",
      x: 60,
      y: Math.min(bottom, 650),
      w: 740,
      h: 18,
      text: `${wps.length > max ? `+ ${wps.length - max} autre(s) · ` : ""}Trait vertical : avancement attendu à date · à droite : fin prévue`,
      size: 11,
      color: C.muted,
    });
  }

  // Panneau météo et commentaires
  prims.push({ t: "rect", x: 840, y: 236, w: 400, h: 432, fill: C.soft, radius: 8 });
  prims.push({ t: "text", x: 860, y: 250, w: 360, h: 20, text: "Météo", size: 12, bold: true, color: C.muted });
  prims.push({ t: "ellipse", x: 860, y: 278, w: 14, h: 14, fill: RAG_COLOR[g.rag] }, { t: "text", x: 882, y: 274, w: 330, h: 22, text: RAG_LABEL[g.rag], size: 16, bold: true, color: C.ink, valign: "middle" });
  prims.push(textBlock(860, 302, 360, 80, g.reasons.map((r) => `• ${r}`).join("\n"), 12));
  prims.push({ t: "text", x: 860, y: 388, w: 360, h: 20, text: "Faits marquants", size: 12, bold: true, color: C.muted });
  prims.push(textBlock(860, 410, 360, 112, d.comments.highlights ?? ""));
  prims.push({ t: "text", x: 860, y: 530, w: 360, h: 20, text: "Décisions / soutien attendus", size: 12, bold: true, color: C.muted });
  prims.push(textBlock(860, 552, 360, 104, d.comments.decisions ?? ""));
  return { key: "summary", title: "Synthèse", prims };
}

function planningSlide(d: ReportData): Slide {
  const wps = d.allWorkpackages.slice(0, 12);
  const ms = d.milestones;
  const prims: Prim[] = [...header("Planning", `Fin prévue ${fmtDate(d.global.finish)} · ${variance(d.global.varianceDays)} · ${ms.length} jalon${ms.length > 1 ? "s" : ""}`)];
  const dates = [...wps.flatMap((w) => [w.start, w.finish]), ...ms.map((m) => m.finish), d.asOf].filter(Boolean) as string[];
  if (dates.length < 2) {
    prims.push({ t: "text", x: 40, y: 140, w: 1000, h: 24, text: "Pas encore de dates planifiées.", size: 14, italic: true, color: C.muted });
    return { key: "planning", title: "Planning", prims };
  }
  const minD = dates.reduce((a, b) => (a < b ? a : b)).slice(0, 7) + "-01T00:00";
  const maxRaw = dates.reduce((a, b) => (a > b ? a : b));
  const [my, mm] = maxRaw.slice(0, 7).split("-").map(Number) as [number, number];
  const maxD = `${mm === 12 ? my + 1 : my}-${String(mm === 12 ? 1 : mm + 1).padStart(2, "0")}-01T00:00`;
  const x0 = 330;
  const x1 = 1240;
  const a = parseLocal(minD);
  const b = parseLocal(maxD);
  const X = (w: string) => x0 + ((parseLocal(w) - a) / (b - a)) * (x1 - x0);
  const top = 118;
  const rows = wps.length + (ms.length ? 1 : 0);
  const rowH = Math.min(44, 480 / Math.max(1, rows));
  const bottom = top + 30 + rows * rowH;

  // Graduations (mois, ou trimestres si la période est longue)
  const months: string[] = [];
  {
    let [y, m] = minD.slice(0, 7).split("-").map(Number) as [number, number];
    for (;;) {
      const k = `${y}-${String(m).padStart(2, "0")}-01T00:00`;
      if (k >= maxD) break;
      months.push(k);
      m += 1;
      if (m > 12) {
        m = 1;
        y += 1;
      }
    }
  }
  const step = months.length > 18 ? 3 : months.length > 10 ? 2 : 1;
  months.forEach((k, i) => {
    const x = X(k);
    prims.push({ t: "line", x1: x, y1: top + 24, x2: x, y2: bottom, color: C.line, width: 1 });
    if (i % step === 0) {
      const [yy, mo] = k.split("-").map(Number) as [number, number];
      prims.push({ t: "text", x: x + 4, y: top, w: 90, h: 20, text: `${MONTHS[mo - 1]} ${String(yy).slice(2)}`, size: 11.5, color: C.muted, valign: "middle" });
    }
  });
  prims.push({ t: "line", x1: x0, y1: top + 24, x2: x1, y2: top + 24, color: C.line, width: 1 });

  wps.forEach((w, i) => {
    const y = top + 30 + i * rowH;
    if (i % 2 === 1) prims.push({ t: "rect", x: 40, y, w: 1200, h: rowH, fill: "#FAFAFC" });
    prims.push(
      { t: "ellipse", x: 40, y: y + rowH / 2 - 6, w: 12, h: 12, fill: RAG_COLOR[w.rag] },
      { t: "text", x: 60, y, w: 262, h: rowH, text: clip(`${w.wbs} ${w.name}`, 36), size: 12.5, color: C.ink, valign: "middle" },
    );
    if (w.start && w.finish) {
      const bx = X(w.start);
      const bw = Math.max(4, X(w.finish) - bx);
      const bh = Math.min(16, rowH * 0.45);
      const by = y + rowH / 2 - bh / 2;
      prims.push({ t: "rect", x: bx, y: by, w: bw, h: bh, fill: C.brandSoft, radius: 3 });
      if (w.progress > 0) prims.push({ t: "rect", x: bx, y: by, w: Math.max(3, (bw * Math.min(100, w.progress)) / 100), h: bh, fill: w.rag === "RED" ? C.red : C.brand, radius: 3 });
    }
  });
  if (ms.length) {
    const y = top + 30 + wps.length * rowH;
    prims.push({ t: "text", x: 60, y, w: 262, h: rowH, text: "Jalons", size: 12.5, bold: true, color: C.ink, valign: "middle" });
    for (const m of ms) {
      if (!m.finish) continue;
      const c = m.done ? C.green : m.daysLate ? C.red : C.ink;
      prims.push({ t: "diamond", x: X(m.finish) - 7, y: y + rowH / 2 - 7, w: 14, h: 14, fill: c });
    }
  }
  // Ligne « à date »
  const tx = X(d.asOf);
  prims.push({ t: "line", x1: tx, y1: top + 20, x2: tx, y2: bottom + 4, color: C.red, width: 1.5, dash: true });
  prims.push({ t: "text", x: tx - 50, y: bottom + 6, w: 100, h: 18, text: `à date ${fmtDate(d.date)}`, size: 11, bold: true, color: C.red, align: "center" });
  prims.push({
    t: "text",
    x: 40,
    y: 650,
    w: 1200,
    h: 18,
    text: `Barre claire : durée planifiée · partie foncée : avancement${d.allWorkpackages.length > wps.length ? ` · ${d.allWorkpackages.length - wps.length} WP non affichés` : ""} · Jalons : vert atteint, rouge en retard`,
    size: 11,
    color: C.muted,
  });
  return { key: "planning", title: "Planning", prims };
}

function wpSlide(d: ReportData, w: WorkpackageReport, horizonDays: number): Slide {
  const cur = d.project.currency;
  const prims: Prim[] = [...header(`${w.wbs} ${w.name}`, `${d.project.levelName} · ${fmtDate(w.start)} → ${fmtDate(w.finish)} · ${variance(w.varianceDays)}`, w.rag)];
  const tiles: [string, string, string, string | undefined][] = [
    ["Avancement", pct(w.progress), `attendu à date : ${pct(w.expected)}`, w.progress + 5 < w.expected ? C.amber : undefined],
    ["Fin prévue", fmtDate(w.finish), w.baselineFinish ? `baseline : ${fmtDate(w.baselineFinish)}` : "pas de baseline", w.varianceDays && w.varianceDays > 0 ? C.red : undefined],
    ["Tâches terminées", `${w.done} / ${w.total}`, `${w.critical} critique${w.critical > 1 ? "s" : ""} restante${w.critical > 1 ? "s" : ""}`, undefined],
    ["Retards / blocages", `${w.late} / ${w.blocked}`, w.late || w.blocked ? "voir points d'attention" : "aucun", w.lateCritical || w.blocked ? C.red : w.late ? C.amber : undefined],
    ["Achats", money(w.purchases, cur, true), "rattachés à ce lot", undefined],
  ];
  tiles.forEach(([l, v, s, tone], i) => prims.push(...tile(40 + i * 243.2, 110, 231, 96, l, v, s, tone)));
  prims.push(...progressBar(40, 220, 1200, 8, w.progress, w.expected));

  // Livrables
  const lvl2 = d.project.structureLevels[1] ?? "Livrable";
  prims.push(sectionLabel(40, 244, 740, `${lvl2}s`));
  const maxRows = 7;
  if (w.deliverables.length) {
    prims.push({
      t: "table",
      x: 40,
      y: 272,
      rowH: 30,
      size: 12,
      cols: [
        { label: "WBS", w: 64 },
        { label: lvl2, w: 336 },
        { label: "Avanc.", w: 76, align: "right" },
        { label: "Fin prévue", w: 98, align: "center" },
        { label: "Statut", w: 166 },
      ],
      rows: w.deliverables.slice(0, maxRows).map((x) => [
        x.wbs,
        { text: clip(x.name, 44), bold: x.critical },
        pct(x.percent),
        { text: fmtDate(x.finish), color: x.late ? C.red : undefined, bold: x.late },
        x.percent >= 100 ? { text: "Terminé", color: C.green } : x.late ? { text: "En retard", color: C.red, bold: true } : x.status ? { text: clip(x.status.name, 22), color: x.status.color } : "",
      ]),
    });
  } else {
    prims.push({ t: "text", x: 40, y: 276, w: 740, h: 22, text: "Aucun élément enfant.", size: 13, italic: true, color: C.muted });
  }
  const shown = Math.min(maxRows, w.deliverables.length);
  if (w.deliverables.length > maxRows) prims.push({ t: "text", x: 40, y: 272 + (shown + 1) * 30 + 2, w: 740, h: 18, text: `+ ${w.deliverables.length - maxRows} autre(s)`, size: 11, color: C.muted });

  // Prochaines étapes
  prims.push(sectionLabel(40, 540, 740, `Prochaines étapes (${horizonDays} j)`));
  const next = w.upcoming.slice(0, 4);
  prims.push(
    textBlock(
      40,
      566,
      740,
      100,
      next.length ? next.map((t) => `${fmtDate(t.start)} → ${fmtDate(t.finish)}   ${clip(t.name, 60)}${t.who ? `  (${clip(t.who, 30)})` : ""}`).join("\n") + (w.upcoming.length > 4 ? `\n+ ${w.upcoming.length - 4} autre(s)` : "") : "Rien de planifié sur l'horizon.",
      12.5,
    ),
  );

  // Points d'attention
  prims.push({ t: "rect", x: 810, y: 244, w: 430, h: 424, fill: C.soft, radius: 8 });
  prims.push({ t: "text", x: 830, y: 256, w: 390, h: 20, text: "Points d'attention", size: 12, bold: true, color: C.muted });
  const items: string[] = [
    ...w.blockedTasks.map((t) => `Bloqué · ${clip(t.name, 40)}${t.blocker ? ` : ${clip(t.blocker, 70)}` : ""}`),
    ...w.lateTasks.filter((t) => !w.blockedTasks.some((b) => b.id === t.id)).map((t) => `Retard ${t.daysLate} j · ${clip(t.name, 50)}${t.critical ? " (critique)" : ""}`),
  ];
  const att = items.length ? items.slice(0, 6).map((s) => `• ${s}`).join("\n") + (items.length > 6 ? `\n+ ${items.length - 6} autre(s)` : "") : `• ${w.reasons.join("\n• ")}`;
  prims.push(textBlock(830, 280, 390, 220, att, 12));
  prims.push({ t: "text", x: 830, y: 508, w: 390, h: 20, text: "Commentaire", size: 12, bold: true, color: C.muted });
  prims.push(textBlock(830, 530, 390, 128, w.comment));
  return { key: `wp-${w.id}`, title: `${w.wbs} ${clip(w.name, 30)}`, prims };
}

function budgetSlide(d: ReportData): Slide {
  const cur = d.project.currency;
  const p = d.purchases;
  const prims: Prim[] = [
    ...header("Budget et achats", p.budget !== null ? `Budget achats ${money(p.budget, cur)} · consommé ${p.usedRatio !== null ? pct(p.usedRatio * 100) : "—"}` : "Aucun budget achats défini (Paramètres du projet)"),
  ];
  const tiles: [string, string, string, string | undefined][] = [
    ["Budget achats", money(p.budget, cur, true), p.budget === null ? "non défini" : "budget initial", undefined],
    ["Total saisi", money(p.total, cur, true), `${d.purchases.recent.length} achat(s)`, p.overBudget ? C.red : undefined],
    ["Engagé", money(p.committed, cur, true), "commandé, reçu, facturé", undefined],
    ["Prévu", money(p.planned, cur, true), "pas encore commandé", undefined],
    ["Reste", money(p.remaining, cur, true), p.remaining === null ? "sans budget" : p.remaining < 0 ? "dépassement" : "disponible", p.remaining !== null && p.remaining < 0 ? C.red : C.green],
    ["Coût planifié", money(d.cost.cost, cur, true), d.cost.budget !== null ? `budget projet : ${money(d.cost.budget, cur, true)}` : "ressources + coûts fixes", d.cost.budget !== null && d.cost.cost > d.cost.budget ? C.red : undefined],
  ];
  tiles.forEach(([l, v, s, tone], i) => prims.push(...tile(40 + i * 202, 110, 190, 104, l, v, s, tone)));
  if (p.budget !== null && p.budget > 0) {
    const w = 1200;
    const c = Math.min(1, p.committed / p.budget);
    const t = Math.min(1, p.total / p.budget);
    prims.push({ t: "rect", x: 40, y: 236, w, h: 14, fill: C.track, radius: 7 });
    if (t > 0) prims.push({ t: "rect", x: 40, y: 236, w: Math.max(14, w * t), h: 14, fill: p.overBudget ? "#F5B5B7" : C.brandSoft, radius: 7 });
    if (c > 0) prims.push({ t: "rect", x: 40, y: 236, w: Math.max(14, w * c), h: 14, fill: p.overBudget ? C.red : C.brand, radius: 7 });
    prims.push({ t: "text", x: 40, y: 254, w: 1200, h: 18, text: "Foncé : engagé · clair : prévu · longueur totale : budget achats", size: 11, color: C.muted });
  }
  if (!p.recent.length) {
    prims.push({ t: "text", x: 40, y: 300, w: 1200, h: 24, text: "Aucun achat saisi pour ce projet.", size: 14, italic: true, color: C.muted });
    return { key: "budget", title: "Budget", prims };
  }
  prims.push(sectionLabel(40, 290, 580, `Achats par ${d.project.levelName.toLowerCase()}`));
  const max = Math.max(...p.byWp.map((x) => x.amount), 1);
  p.byWp.slice(0, 8).forEach((x, i) => {
    const y = 322 + i * 40;
    prims.push(
      { t: "text", x: 40, y, w: 230, h: 40, text: clip(x.name, 32), size: 12.5, color: C.ink, valign: "middle" },
      { t: "rect", x: 280, y: y + 13, w: Math.max(3, (240 * x.amount) / max), h: 14, fill: C.brandSoft, radius: 3 },
    );
    if (x.committed > 0) prims.push({ t: "rect", x: 280, y: y + 13, w: Math.max(3, (240 * x.committed) / max), h: 14, fill: C.brand, radius: 3 });
    prims.push({ t: "text", x: 526, y, w: 94, h: 40, text: money(x.amount, cur, true), size: 12.5, bold: true, color: C.ink, align: "right", valign: "middle" });
  });
  prims.push(sectionLabel(660, 290, 580, "Derniers achats"));
  prims.push({
    t: "table",
    x: 660,
    y: 322,
    rowH: 30,
    size: 11.5,
    cols: [
      { label: "Date", w: 76, align: "center" },
      { label: "Libellé", w: 206 },
      { label: "Fournisseur", w: 120 },
      { label: "Statut", w: 80 },
      { label: "Montant", w: 98, align: "right" },
    ],
    rows: p.recent.slice(0, 9).map((x) => [fmtDate(x.date), clip(x.name, 30), clip(x.supplier || "—", 17), x.status, { text: money(x.amount, cur), bold: true }]),
  });
  return { key: "budget", title: "Budget", prims };
}

/** Slides « tableau » paginés (chemin critique, retards, bloquants, risques, échéances, jalons). */
function tableSlides(key: string, title: string, subtitle: string, cols: { label: string; w: number; align?: "left" | "center" | "right" }[], rows: Cell[][], empty: string, perPage = 12): Slide[] {
  if (!rows.length) {
    return [
      {
        key,
        title,
        prims: [...header(title, subtitle), { t: "rect", x: 40, y: 130, w: 1200, h: 70, fill: C.soft, radius: 8 }, { t: "text", x: 64, y: 130, w: 1150, h: 70, text: empty, size: 16, color: C.green, bold: true, valign: "middle" }],
      },
    ];
  }
  const pages = Math.ceil(rows.length / perPage);
  return Array.from({ length: pages }, (_, i) => ({
    key: `${key}-${i}`,
    title: pages > 1 ? `${title} (${i + 1}/${pages})` : title,
    prims: [...header(pages > 1 ? `${title} (${i + 1}/${pages})` : title, subtitle), { t: "table", x: 40, y: 118, rowH: 36, size: 12, cols, rows: rows.slice(i * perPage, (i + 1) * perPage) } as Prim],
  }));
}

const who = (t: TaskRow, n: number) => clip(t.who || "—", n);

function footer(d: ReportData, n: number, total: number): Prim[] {
  return [
    { t: "line", x1: 40, y1: 684, x2: 1240, y2: 684, color: C.line, width: 1 },
    { t: "text", x: 40, y: 690, w: 1000, h: 18, text: clip(`${d.project.code ? `${d.project.code} · ` : ""}${d.project.name} — Rapport de statut du ${fmtDate(d.date)}`, 140), size: 11, color: C.muted, valign: "middle" },
    { t: "text", x: 1040, y: 690, w: 200, h: 18, text: `${n} / ${total}`, size: 11, color: C.muted, align: "right", valign: "middle" },
  ];
}

export function buildSlides(d: ReportData, opts: ReportOptions): Slide[] {
  const s = opts.sections;
  const out: Slide[] = [];
  if (s.title) out.push(titleSlide(d));
  if (s.summary) out.push(summarySlide(d));
  if (s.planning) {
    out.push(planningSlide(d));
    if (d.milestones.length)
      out.push(
        ...tableSlides(
          "milestones",
          "Jalons",
          `${d.milestones.filter((m) => m.done).length} atteint(s) sur ${d.milestones.length}${d.hasBaseline ? "" : " · pas de baseline enregistrée"}`,
          [
            { label: "WBS", w: 80 },
            { label: "Jalon", w: 420 },
            { label: d.project.levelName, w: 260 },
            { label: "Prévu", w: 110, align: "center" },
            { label: "Baseline", w: 110, align: "center" },
            { label: "Écart", w: 90, align: "right" },
            { label: "Statut", w: 130 },
          ],
          d.milestones.map((m) => {
            const v = m.baselineFinish && m.finish ? Math.round((parseLocal(m.finish.slice(0, 10) + "T00:00") - parseLocal(m.baselineFinish.slice(0, 10) + "T00:00")) / 1440) : null;
            return [
              m.wbs,
              { text: clip(m.name, 58), bold: m.critical },
              clip(m.wp || "—", 34),
              fmtDate(m.finish),
              fmtDate(m.baselineFinish),
              v === null ? "—" : { text: v === 0 ? "0 j" : `${v > 0 ? "+" : ""}${v} j`, color: v > 0 ? C.red : v < 0 ? C.green : undefined, bold: v !== 0 },
              m.done ? { text: "Atteint", color: C.green, bold: true } : m.daysLate ? { text: `En retard (${m.daysLate} j)`, color: C.red, bold: true } : "À venir",
            ];
          }),
          "Aucun jalon.",
        ),
      );
  }
  if (s.workpackages) for (const w of d.workpackages) out.push(wpSlide(d, w, opts.horizonDays));
  if (s.critical)
    out.push(
      ...tableSlides(
        "critical",
        "Chemin critique",
        `${d.critical.length} tâche${d.critical.length > 1 ? "s" : ""} critique${d.critical.length > 1 ? "s" : ""} non terminée${d.critical.length > 1 ? "s" : ""} · fin du projet ${fmtDate(d.global.finish)} · tout retard sur ces tâches décale la fin`,
        [
          { label: "WBS", w: 70 },
          { label: "Tâche", w: 370 },
          { label: d.project.levelName, w: 210 },
          { label: "Début", w: 95, align: "center" },
          { label: "Fin", w: 95, align: "center" },
          { label: "Marge", w: 75, align: "right" },
          { label: "Avanc.", w: 75, align: "right" },
          { label: "Responsable", w: 210 },
        ],
        d.critical.map((t) => [t.wbs, { text: clip(t.name, 52), bold: true }, clip(t.wp || "—", 28), fmtDate(t.start), { text: fmtDate(t.finish), color: t.daysLate ? C.red : undefined, bold: !!t.daysLate }, t.slackDays === null ? "—" : `${String(t.slackDays).replace(".", ",")} j`, pct(t.percent), who(t, 28)]),
        "Aucune tâche critique restante.",
      ),
    );
  if (s.budget) out.push(budgetSlide(d));
  if (s.blockers)
    out.push(
      ...tableSlides(
        "blockers",
        "Points bloquants",
        `${d.blockers.length} tâche${d.blockers.length > 1 ? "s" : ""} au statut bloqué ou avec un obstacle signalé`,
        [
          { label: "WBS", w: 70 },
          { label: "Tâche", w: 290 },
          { label: d.project.levelName, w: 180 },
          { label: "Statut", w: 120 },
          { label: "Point bloquant", w: 340 },
          { label: "Responsable", w: 200 },
        ],
        d.blockers.map((t) => [t.wbs, { text: clip(t.name, 40), bold: t.critical }, clip(t.wp || "—", 24), t.status ? { text: clip(t.status.name, 15), color: t.status.color, bold: true } : "—", clip(t.blocker || "—", 50), who(t, 26)]),
        "Aucun point bloquant.",
        11,
      ),
    );
  if (s.late)
    out.push(
      ...tableSlides(
        "late",
        "Tâches en retard",
        `${d.late.length} tâche${d.late.length > 1 ? "s" : ""} dont la fin prévue est dépassée au ${fmtDate(d.date)}`,
        [
          { label: "WBS", w: 70 },
          { label: "Tâche", w: 360 },
          { label: d.project.levelName, w: 200 },
          { label: "Fin prévue", w: 100, align: "center" },
          { label: "Retard", w: 90, align: "right" },
          { label: "Avanc.", w: 75, align: "right" },
          { label: "Critique", w: 85, align: "center" },
          { label: "Responsable", w: 220 },
        ],
        d.late.map((t) => [t.wbs, clip(t.name, 50), clip(t.wp || "—", 27), fmtDate(t.finish), { text: `${t.daysLate} j`, color: C.red, bold: true }, pct(t.percent), t.critical ? { text: "Oui", color: C.red, bold: true } : "—", who(t, 30)]),
        "Aucune tâche en retard.",
      ),
    );
  if (s.risks) {
    const lvl = (sc: number) => (sc >= 15 ? "#E5484D" : sc >= 8 ? "#F59E0B" : sc >= 4 ? "#EAB308" : "#10B981");
    const st: Record<string, string> = { OPEN: "Ouvert", MONITORING: "Surveillé", MITIGATED: "Atténué", CLOSED: "Clos" };
    out.push(
      ...tableSlides(
        "risks",
        "Risques",
        `${d.risks.length} risque${d.risks.length > 1 ? "s" : ""} non clos, classés par criticité (probabilité × impact)`,
        [
          { label: "Code", w: 70 },
          { label: "Risque", w: 350 },
          { label: "P × I", w: 80, align: "center" },
          { label: "Statut", w: 110 },
          { label: "Responsable", w: 170 },
          { label: "Atténuation", w: 420 },
        ],
        d.risks.map((r) => [r.code, { text: clip(r.title, 48), bold: r.score >= 15 }, { text: String(r.score), fill: lvl(r.score), color: "#FFFFFF", bold: true }, st[r.status] ?? r.status, clip(r.ownerName ?? "—", 22), clip(r.mitigation || "—", 58)]),
        "Aucun risque ouvert.",
        10,
      ),
    );
  }
  if (s.upcoming)
    out.push(
      ...tableSlides(
        "upcoming",
        "Prochaines échéances",
        `Tâches qui commencent ou se terminent du ${fmtDate(d.date)} au ${fmtDate(d.horizonEnd)} (${opts.horizonDays} jours)`,
        [
          { label: "WBS", w: 70 },
          { label: "Tâche", w: 380 },
          { label: d.project.levelName, w: 210 },
          { label: "Début", w: 100, align: "center" },
          { label: "Fin", w: 100, align: "center" },
          { label: "Avanc.", w: 75, align: "right" },
          { label: "Responsable", w: 265 },
        ],
        d.upcoming.map((t) => [t.wbs, { text: clip(t.name, 52), bold: t.critical || t.milestone }, clip(t.wp || "—", 28), fmtDate(t.start), fmtDate(t.finish), pct(t.percent), who(t, 36)]),
        "Rien de planifié sur cet horizon.",
      ),
    );
  out.forEach((sl, i) => {
    if (!sl.dark) sl.prims.push(...footer(d, i + 1, out.length));
  });
  return out;
}
