/**
 * Export PDF vectoriel du Gantt (jsPDF), indépendant de l'impression du navigateur.
 * Tableau (WBS, nom, durée, début, fin, %) + barres, jalons, récapitulatives, liens,
 * échelle de temps ajustée à la largeur de page, pagination verticale avec en-têtes répétés.
 */
import { parseLocal } from "@dasoflow/engine";
import type { DependencyDTO, ProjectDTO, TaskDTO } from "@/lib/model";
import { formatDays, formatWall } from "@/lib/utils";
import { buildTicks, PX_PER_DAY, type Zoom } from "./scale";

export type PdfFormat = "a3" | "a4";

export interface GanttPdfInput {
  project: ProjectDTO;
  rows: TaskDTO[];
  dependencies: DependencyDTO[];
  /** Colorer le chemin critique (mode expert avec l'option activée). */
  critical: boolean;
  format: PdfFormat;
  locale?: "fr" | "en";
  /** Périmètre imprimé, rappelé dans l'en-tête (ex. « Workpackages : 1 Études, 3 Automation »). */
  scope?: string;
  /** Commencer une nouvelle page avant chacune de ces lignes (un workpackage par page). */
  breakBefore?: Set<string>;
}

type RGB = [number, number, number];
const INDIGO: RGB = [32, 32, 55];
const BLUE: RGB = [52, 52, 232];
const BLUE_LIGHT: RGB = [168, 168, 246];
const RED: RGB = [214, 54, 64];
const RED_LIGHT: RGB = [240, 170, 174];
const GREY: RGB = [120, 120, 140];
const LINE: RGB = [222, 222, 232];
const ZEBRA: RGB = [247, 247, 251];
const TEXT: RGB = [32, 32, 55];
const MUTED: RGB = [110, 110, 130];

/** Les polices standard PDF sont en Latin-1 : on remplace les rares caractères hors jeu. */
const MAP: Record<string, string> = { "→": "->", "←": "<-", "’": "'", "‘": "'", "“": '"', "”": '"', "–": "-", "—": "-", "…": "...", "•": "-", "≥": ">=", "≤": "<=", "€": "EUR", " ": " ", " ": " " };
export const pdfText = (s: string) => [...s].map((c) => MAP[c] ?? (c.charCodeAt(0) > 255 ? "?" : c)).join("");

const DAY = 1440;

export async function buildGanttPdf(input: GanttPdfInput) {
  const { jsPDF } = await import("jspdf");
  const { project, rows, critical, format } = input;
  const locale = input.locale ?? "fr";
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 10;
  const big = format === "a3";

  // ---- Mise en page ------------------------------------------------------------
  const HEADER = 17;
  const FOOTER = 8;
  const SCALE_H = 10;
  const ROW = big ? 5.6 : 5;
  const FS = big ? 7.5 : 6.8;
  const cols = [
    { key: "wbs", label: "WBS", w: 11, align: "left" as const },
    { key: "name", label: "Nom", w: big ? 82 : 60, align: "left" as const },
    { key: "dur", label: "Durée", w: 14, align: "right" as const },
    { key: "start", label: "Début", w: 16, align: "right" as const },
    { key: "finish", label: "Fin", w: 16, align: "right" as const },
    { key: "pct", label: "%", w: 10, align: "right" as const },
  ];
  const tableW = cols.reduce((s, c) => s + c.w, 0);
  const tlX = M + tableW;
  const tlW = W - M - tlX;
  const bodyTop = M + HEADER + SCALE_H;
  const bodyBottom = H - M - FOOTER;
  const perPage = Math.max(1, Math.floor((bodyBottom - bodyTop) / ROW));
  // Découpage en pages : pleines, avec saut forcé avant les lignes demandées (un WP par page).
  const chunks: TaskDTO[][] = [[]];
  for (const t of rows) {
    const cur = chunks[chunks.length - 1]!;
    if (cur.length >= perPage || (cur.length > 0 && input.breakBefore?.has(t.id))) chunks.push([t]);
    else cur.push(t);
  }
  const pages = chunks.length;

  // ---- Échelle de temps ajustée à la largeur -----------------------------------
  let lo = Infinity;
  let hi = -Infinity;
  for (const t of rows) {
    if (t.start) lo = Math.min(lo, parseLocal(t.start));
    if (t.finish) hi = Math.max(hi, parseLocal(t.finish));
  }
  if (!Number.isFinite(lo)) {
    lo = parseLocal(project.startDate);
    hi = lo + 30 * DAY;
  }
  const span = Math.max(7, Math.ceil(hi / DAY) - Math.floor(lo / DAY));
  const pad = Math.max(1, Math.round(span * 0.03));
  const fromDay = Math.floor(lo / DAY) - pad;
  const toDay = Math.ceil(hi / DAY) + pad;
  const mmPerDay = tlW / (toDay - fromDay);
  const zoom: Zoom = mmPerDay >= 4.5 ? "day" : mmPerDay >= 1.2 ? "week" : mmPerDay >= 0.25 ? "month" : mmPerDay >= 0.07 ? "quarter" : "year";
  const ticks = buildTicks(zoom, fromDay, toDay, locale);
  const k = mmPerDay / PX_PER_DAY[zoom];
  const xOf = (wall: number) => tlX + (wall / DAY - fromDay) * mmPerDay;

  // ---- Outils de dessin --------------------------------------------------------
  const fill = (c: RGB) => doc.setFillColor(c[0], c[1], c[2]);
  const stroke = (c: RGB) => doc.setDrawColor(c[0], c[1], c[2]);
  const color = (c: RGB) => doc.setTextColor(c[0], c[1], c[2]);
  const fit = (s: string, w: number) => {
    let t = pdfText(s);
    if (doc.getTextWidth(t) <= w) return t;
    while (t.length > 1 && doc.getTextWidth(`${t}...`) > w) t = t.slice(0, -1);
    return `${t}...`;
  };
  const cellText = (s: string, x: number, w: number, y: number, align: "left" | "right") => {
    const t = fit(s, w - 2);
    doc.text(t, align === "left" ? x + 1 : x + w - 1, y, { align, baseline: "middle" });
  };

  const today = Math.floor(Date.now() / 86_400_000);
  const editedOn = new Intl.DateTimeFormat("fr-BE", { day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date());
  const projectFinish = rows.reduce<string | null>((m, t) => (t.finish && (!m || t.finish > m) ? t.finish : m), null);

  const drawHeader = () => {
    // Pictogramme « d » Dasolabs
    fill(BLUE);
    doc.circle(M + 4, M + 5, 4, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    color([255, 255, 255]);
    doc.text("d", M + 4, M + 5.2, { align: "center", baseline: "middle" });
    color(TEXT);
    doc.setFontSize(14);
    doc.text(fit(project.name, W - 2 * M - 80), M + 11, M + 3.8, { baseline: "middle" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    color(MUTED);
    const meta = [project.code, project.clientName, `Début ${formatWall(project.startDate)}`, projectFinish ? `Fin prévue ${formatWall(projectFinish)}` : null, `${rows.length} tâches`, input.scope].filter(Boolean).join("   ·   ");
    doc.text(fit(meta, W - 2 * M - 70), M + 11, M + 9.3, { baseline: "middle" });
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    color(INDIGO);
    doc.text("DasoFlow", W - M, M + 3.8, { align: "right", baseline: "middle" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    color(MUTED);
    doc.text(pdfText(`Édité le ${editedOn}`), W - M, M + 9.3, { align: "right", baseline: "middle" });
    stroke(INDIGO);
    doc.setLineWidth(0.4);
    doc.line(M, M + HEADER - 3, W - M, M + HEADER - 3);
  };

  const drawScaleAndGrid = (bodyH: number) => {
    const y0 = M + HEADER;
    doc.setFontSize(FS - 0.5);
    // En-tête du tableau
    fill(ZEBRA);
    doc.rect(M, y0, W - 2 * M, SCALE_H, "F");
    doc.setFont("helvetica", "bold");
    color(TEXT);
    let x = M;
    for (const c of cols) {
      cellText(c.label, x, c.w, y0 + SCALE_H / 2 + 0.6, c.align);
      x += c.w;
    }
    // Échelle (deux niveaux)
    stroke(LINE);
    doc.setLineWidth(0.15);
    doc.setFont("helvetica", "bold");
    for (const t of ticks.top) {
      const tx = tlX + t.x * k;
      const tw = t.w * k;
      doc.line(tx, y0, tx, y0 + SCALE_H / 2);
      if (doc.getTextWidth(pdfText(t.label)) < tw - 1.5) doc.text(pdfText(t.label), tx + 1, y0 + SCALE_H / 4 + 0.4, { baseline: "middle" });
    }
    doc.setFont("helvetica", "normal");
    color(MUTED);
    for (const t of ticks.bottom) {
      const tx = tlX + t.x * k;
      const tw = t.w * k;
      if (doc.getTextWidth(pdfText(t.label)) < tw - 1) doc.text(pdfText(t.label), tx + tw / 2, y0 + (SCALE_H * 3) / 4 + 0.4, { align: "center", baseline: "middle" });
      // Quadrillage vertical
      doc.line(tx, y0 + SCALE_H / 2, tx, bodyTop + bodyH);
    }
    doc.line(tlX, y0 + SCALE_H / 2, W - M, y0 + SCALE_H / 2);
    // Week-ends (zoom jour / semaine)
    if (zoom === "day" || (zoom === "week" && mmPerDay >= 1.6)) {
      doc.setFillColor(242, 242, 247);
      for (let d = fromDay; d < toDay; d++) {
        const wd = new Date(d * 86_400_000).getUTCDay();
        if (wd === 0 || wd === 6) doc.rect(tlX + (d - fromDay) * mmPerDay, bodyTop, mmPerDay, bodyH, "F");
      }
    }
    // Cadre
    stroke([200, 200, 214]);
    doc.setLineWidth(0.25);
    doc.rect(M, y0, W - 2 * M, SCALE_H + bodyH);
    doc.line(tlX, y0, tlX, bodyTop + bodyH);
    doc.line(M, bodyTop, W - M, bodyTop);
  };

  const drawFooter = (page: number) => {
    const y = H - M - 2;
    doc.setFontSize(7);
    doc.setFont("helvetica", "normal");
    color(MUTED);
    doc.text("DasoFlow · From ideas to execution. A Dasolabs product.", M, y, { baseline: "middle" });
    doc.text(`Page ${page} / ${pages}`, W - M, y, { align: "right", baseline: "middle" });
    // Légende
    let lx = W / 2 - 70;
    const item = (draw: () => void, label: string) => {
      draw();
      doc.text(pdfText(label), lx + 7, y, { baseline: "middle" });
      lx += 9 + doc.getTextWidth(pdfText(label)) + 6;
    };
    item(() => {
      fill(BLUE_LIGHT);
      doc.rect(lx, y - 1.2, 5, 2.4, "F");
    }, "Tâche");
    item(() => {
      fill(BLUE);
      doc.rect(lx, y - 1.2, 5, 2.4, "F");
    }, "Avancement");
    if (critical)
      item(() => {
        fill(RED_LIGHT);
        doc.rect(lx, y - 1.2, 5, 2.4, "F");
      }, "Chemin critique");
    item(() => {
      fill(INDIGO);
      doc.rect(lx, y - 0.8, 5, 1.6, "F");
    }, "Récapitulative");
    item(() => {
      fill(INDIGO);
      diamond(lx + 2.5, y, 1.6);
    }, "Jalon");
  };

  const diamond = (cx: number, cy: number, r: number) => {
    doc.triangle(cx - r, cy, cx, cy - r, cx + r, cy, "F");
    doc.triangle(cx - r, cy, cx, cy + r, cx + r, cy, "F");
  };

  // ---- Pages -------------------------------------------------------------------
  for (let page = 0; page < pages; page++) {
    if (page > 0) doc.addPage();
    const slice = chunks[page]!;
    const bodyH = slice.length * ROW;
    drawHeader();
    drawScaleAndGrid(bodyH);

    const rowY = new Map<string, number>();
    const geo = new Map<string, { x1: number; x2: number; y: number; ms: boolean }>();

    slice.forEach((t, i) => {
      const y = bodyTop + i * ROW;
      const cy = y + ROW / 2;
      rowY.set(t.id, cy);
      if (i % 2 === 1) {
        doc.setFillColor(ZEBRA[0], ZEBRA[1], ZEBRA[2]);
        doc.rect(M + 0.1, y, tableW - 0.2, ROW, "F");
      }
      // Tableau
      doc.setFontSize(FS);
      doc.setFont("helvetica", t.isSummary ? "bold" : "normal");
      color(TEXT);
      const indent = Math.max(0, t.outlineLevel - 1) * 3;
      const values: Record<string, string> = {
        wbs: t.wbs,
        name: t.name || "(sans nom)",
        dur: t.isMilestone ? "0 j" : formatDays(t.computedDurationMin),
        start: formatWall(t.start),
        finish: formatWall(t.finish),
        pct: `${Math.round(t.isSummary ? t.rolledPercent : t.percentComplete)} %`,
      };
      let x = M;
      for (const c of cols) {
        if (c.key === "name") cellText(values.name!, x + indent, c.w - indent, cy + 0.3, "left");
        else {
          if (c.key === "wbs") color(MUTED);
          cellText(values[c.key]!, x, c.w, cy + 0.3, c.align);
          color(TEXT);
        }
        x += c.w;
      }
      stroke([236, 236, 242]);
      doc.setLineWidth(0.1);
      doc.line(M, y + ROW, W - M, y + ROW);

      // Barre
      if (!t.start || !t.finish) return;
      const x1 = xOf(parseLocal(t.start));
      const x2 = Math.max(x1 + 0.4, xOf(parseLocal(t.finish)));
      const crit = critical && t.critical && !t.isSummary;
      if (t.isMilestone) {
        fill(crit ? RED : INDIGO);
        diamond(x1, cy, 1.9);
        doc.setFontSize(FS - 1);
        doc.setFont("helvetica", "normal");
        color(MUTED);
        doc.text(formatWall(t.start), x1 + 2.8, cy + 0.3, { baseline: "middle" });
        geo.set(t.id, { x1, x2: x1, y: cy, ms: true });
        return;
      }
      if (t.isSummary) {
        const h = ROW * 0.22;
        fill(INDIGO);
        doc.rect(x1, cy - h, x2 - x1, h * 1.6, "F");
        doc.triangle(x1, cy + h * 0.6, x1 + 1.4, cy + h * 0.6, x1, cy + h * 0.6 + 1.3, "F");
        doc.triangle(x2, cy + h * 0.6, x2 - 1.4, cy + h * 0.6, x2, cy + h * 0.6 + 1.3, "F");
      } else {
        const h = ROW * 0.56;
        fill(crit ? RED_LIGHT : BLUE_LIGHT);
        doc.roundedRect(x1, cy - h / 2, x2 - x1, h, 0.6, 0.6, "F");
        const pct = Math.min(100, Math.max(0, t.percentComplete));
        if (pct > 0) {
          fill(crit ? RED : BLUE);
          doc.roundedRect(x1, cy - h / 2, ((x2 - x1) * pct) / 100, h, 0.6, 0.6, "F");
        }
      }
      geo.set(t.id, { x1, x2, y: cy, ms: false });
    });

    // Aujourd'hui
    if (today >= fromDay && today <= toDay) {
      const tx = tlX + (today - fromDay) * mmPerDay;
      doc.setDrawColor(RED[0], RED[1], RED[2]);
      doc.setLineWidth(0.3);
      doc.setLineDashPattern([1, 1], 0);
      doc.line(tx, bodyTop, tx, bodyTop + bodyH);
      doc.setLineDashPattern([], 0);
    }

    // Liens (quand les deux tâches sont sur la même page)
    doc.setLineWidth(0.2);
    stroke(GREY);
    fill(GREY);
    for (const d of input.dependencies) {
      const a = geo.get(d.predecessorId);
      const b = geo.get(d.successorId);
      if (!a || !b) continue;
      const fromEnd = d.type === "FS" || d.type === "FF";
      const toStart = d.type === "FS" || d.type === "SS";
      const sx = fromEnd ? a.x2 + (a.ms ? 1.9 : 0) : a.x1 - (a.ms ? 1.9 : 0);
      const tx = toStart ? b.x1 - (b.ms ? 1.9 : 0) : b.x2 + (b.ms ? 1.9 : 0);
      const dOut = fromEnd ? 1 : -1;
      const dIn = toStart ? 1 : -1; // 1 : la flèche entre par la gauche
      const ax = sx + dOut * 1.5;
      const pts: [number, number][] = [[sx, a.y], [ax, a.y]];
      if ((tx - ax) * dIn > 0.8) {
        pts.push([ax, b.y], [tx, b.y]);
      } else {
        const midY = a.y + (b.y > a.y ? ROW / 2 : -ROW / 2);
        const bx = tx - dIn * 1.5;
        pts.push([ax, midY], [bx, midY], [bx, b.y], [tx, b.y]);
      }
      for (let i = 1; i < pts.length; i++) doc.line(pts[i - 1]![0], pts[i - 1]![1], pts[i]![0], pts[i]![1]);
      const [ex, ey] = pts[pts.length - 1]!;
      doc.triangle(ex, ey, ex - dIn * 1.2, ey - 0.7, ex - dIn * 1.2, ey + 0.7, "F");
    }

    drawFooter(page + 1);
  }

  const name = `${project.code || "projet"}-gantt${input.scope ? "-selection" : ""}.pdf`;
  return { doc, name };
}

/** Télécharge le PDF ; `print` ouvre le PDF dans un nouvel onglet pour l'imprimer (repli : téléchargement). */
export async function exportGanttPdf(input: GanttPdfInput, mode: "download" | "print" = "download") {
  const { doc, name } = await buildGanttPdf(input);
  if (mode === "print") {
    doc.autoPrint();
    const url = URL.createObjectURL(doc.output("blob"));
    const w = window.open(url, "_blank");
    if (w) {
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      return;
    }
    URL.revokeObjectURL(url);
  }
  doc.save(name);
}
