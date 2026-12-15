/**
 * Export PDF du registre des points ouverts (A4 paysage) : en-tête au nom du projet, indicateurs,
 * tableau paginé avec en-tête de colonnes répété, pied de page numéroté.
 */
import { pdfText } from "@/components/gantt/gantt-pdf";
import { ageDays, isActive, isOverdue, OP_PRIORITY, OP_STATUS, OP_TYPES, opRef, type OpenPointDTO } from "@/lib/open-points";

type RGB = [number, number, number];
const NAVY: RGB = [32, 32, 55];
const BLUE: RGB = [52, 52, 232];
const TEXT: RGB = [32, 32, 55];
const MUTED: RGB = [110, 110, 130];
const LINE: RGB = [222, 222, 232];
const ZEBRA: RGB = [248, 248, 252];
const hex = (h: string): RGB => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const tint = (c: RGB, a: number): RGB => c.map((v) => Math.round(255 - (255 - v) * a)) as RGB;
const fmt = (iso: string | null | undefined) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "");

export interface OpenPointsPdfInput {
  project: { code: string; name: string; clientName: string | null };
  points: OpenPointDTO[];
  ownerName: (p: OpenPointDTO) => string;
  taskLabel: (p: OpenPointDTO) => string;
  /** Description du filtre appliqué (vide = tous les points). */
  scope: string;
}

export async function exportOpenPointsPdf(input: OpenPointsPdfInput) {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 10;
  const fill = (c: RGB) => doc.setFillColor(c[0], c[1], c[2]);
  const stroke = (c: RGB) => doc.setDrawColor(c[0], c[1], c[2]);
  const color = (c: RGB) => doc.setTextColor(c[0], c[1], c[2]);
  const t = (s: string) => pdfText(s);
  const fit = (s: string, w: number) => {
    let x = t(s);
    if (doc.getTextWidth(x) <= w) return x;
    while (x.length > 1 && doc.getTextWidth(`${x}...`) > w) x = x.slice(0, -1);
    return `${x}...`;
  };
  const { project, points } = input;
  const editedOn = new Intl.DateTimeFormat("fr-BE", { day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date());

  // ---- En-tête (première page complète, pages suivantes réduites) -------------------------
  const BAND = 26;
  const drawBand = (first: boolean) => {
    const h = first ? BAND : 13;
    fill(NAVY);
    doc.rect(0, 0, W, h, "F");
    fill(BLUE);
    doc.rect(0, h, W, 1.2, "F");
    fill(BLUE);
    doc.circle(M + 5, h / 2, first ? 5.5 : 4, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(first ? 15 : 11);
    color([255, 255, 255]);
    doc.text("d", M + 5, h / 2 + 0.3, { align: "center", baseline: "middle" });
    if (first) {
      doc.setFontSize(17);
      doc.text(t("Registre des points ouverts"), M + 14, 10, { baseline: "middle" });
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9.5);
      color([200, 200, 232]);
      doc.text(fit(`${project.code}  ·  ${project.name}${project.clientName ? `  ·  ${project.clientName}` : ""}`, W - 2 * M - 80), M + 14, 18.5, { baseline: "middle" });
      doc.setFontSize(8.5);
      doc.text(t("RIDA : Risques · Informations · Décisions · Actions · Questions"), W - M, 10, { align: "right", baseline: "middle" });
      doc.text(t(`Édité le ${editedOn}`), W - M, 18.5, { align: "right", baseline: "middle" });
    } else {
      doc.setFontSize(10.5);
      doc.text(fit(`Registre des points ouverts  ·  ${project.code} - ${project.name}`, W - 2 * M - 40), M + 12, h / 2, { baseline: "middle" });
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      color([200, 200, 232]);
      doc.text(t(`Édité le ${editedOn}`), W - M, h / 2, { align: "right", baseline: "middle" });
    }
    return h + 1.2;
  };

  // ---- Indicateurs -------------------------------------------------------------------------
  const drawKpis = (y: number) => {
    const active = points.filter(isActive);
    const kpis: [string, number, RGB][] = [
      ["Points", points.length, NAVY],
      ["Actifs", active.length, BLUE],
      ["En retard", active.filter((p) => isOverdue(p)).length, [217, 119, 6]],
      ["Priorité haute", active.filter((p) => p.priority === "HIGH").length, [229, 72, 77]],
      ["Sans responsable", active.filter((p) => !p.ownerId && !p.ownerName).length, MUTED],
      ["Clôturés", points.filter((p) => p.status === "CLOSED").length, [16, 185, 129]],
    ];
    const w = 31, gap = 2.6;
    kpis.forEach(([label, v, c], i) => {
      const x = M + i * (w + gap);
      fill(tint(c, 0.08));
      stroke(tint(c, 0.35));
      doc.setLineWidth(0.25);
      doc.roundedRect(x, y, w, 13, 1.5, 1.5, "FD");
      fill(c);
      doc.rect(x, y + 1.5, 0.9, 10, "F");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(13);
      color(c);
      doc.text(String(v), x + 4, y + 5.6, { baseline: "middle" });
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.5);
      color(MUTED);
      doc.text(t(label), x + 4, y + 10.3, { baseline: "middle" });
    });
    // Répartition par type
    const x = M + kpis.length * (w + gap) + 3;
    doc.setFontSize(7.5);
    color(MUTED);
    doc.text(t("Par type"), x, y + 2.8, { baseline: "middle" });
    const x0 = x;
    Object.entries(OP_TYPES).forEach(([k, def], i) => {
      const n = points.filter((p) => p.type === k).length;
      const cx = x0 + (i % 3) * ((W - M - x0) / 3);
      const cy = y + 7 + Math.floor(i / 3) * 4.6;
      fill(hex(def.color));
      doc.circle(cx + 1, cy, 0.9, "F");
      color(TEXT);
      doc.text(t(`${def.label} ${n}`), cx + 2.8, cy, { baseline: "middle" });
    });
    if (input.scope) {
      doc.setFontSize(7.5);
      color(MUTED);
      doc.text(fit(`Filtre : ${input.scope}`, W - 2 * M), M, y + 17.5, { baseline: "middle" });
      return y + 21;
    }
    return y + 17;
  };

  // ---- Tableau -----------------------------------------------------------------------------
  const cols = [
    { key: "ref", label: "Réf.", w: 15 },
    { key: "type", label: "Type", w: 22 },
    { key: "subject", label: "Sujet, contexte et réponse", w: 103 },
    { key: "raised", label: "Soulevé par", w: 28 },
    { key: "owner", label: "Responsable", w: 30 },
    { key: "due", label: "Échéance", w: 21 },
    { key: "prio", label: "Priorité", w: 18 },
    { key: "status", label: "Statut", w: 20 },
  ];
  const tableW = cols.reduce((s, c) => s + c.w, 0);
  const scale = (W - 2 * M) / tableW;
  cols.forEach((c) => (c.w *= scale));
  const X: number[] = [];
  cols.reduce((x, c) => (X.push(x), x + c.w), M);
  const HEAD_H = 7;
  const drawHead = (y: number) => {
    fill([238, 238, 248]);
    doc.rect(M, y, W - 2 * M, HEAD_H, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    color(NAVY);
    cols.forEach((c, i) => doc.text(t(c.label), X[i]! + 1.5, y + HEAD_H / 2, { baseline: "middle" }));
    return y + HEAD_H;
  };
  const pill = (label: string, c: RGB, x: number, y: number, maxW: number) => {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.8);
    const tw = Math.min(maxW, doc.getTextWidth(t(label)) + 4);
    fill(tint(c, 0.14));
    doc.roundedRect(x, y - 2.2, tw, 4.4, 2.1, 2.1, "F");
    color(c);
    doc.text(fit(label, tw - 3), x + 2, y, { baseline: "middle" });
  };

  const LH = 3.5; // hauteur de ligne de texte (mm)
  const today = new Date().toISOString().slice(0, 10);
  let page = 1;
  let y = drawBand(true);
  y = drawKpis(y + 5);
  y = drawHead(y);
  const bottom = H - M - 6;

  points.forEach((p, idx) => {
    // Contenu de la cellule « Sujet »
    const sw = cols[2]!.w - 3;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.2);
    const title = doc.splitTextToSize(t(p.title), sw) as string[];
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.3);
    const desc = p.description ? (doc.splitTextToSize(t(p.description), sw) as string[]).slice(0, 6) : [];
    doc.setFont("helvetica", "italic");
    const resp = p.response ? (doc.splitTextToSize(t(`Réponse : ${p.response}`), sw - 2) as string[]).slice(0, 5) : [];
    const task = input.taskLabel(p);
    const lines = title.length + desc.length + resp.length + (task ? 1 : 0);
    const rowH = Math.max(9, lines * LH + 3.5);
    if (y + rowH > bottom) {
      doc.addPage();
      page++;
      y = drawBand(false) + 4;
      y = drawHead(y);
    }
    if (idx % 2) {
      fill(ZEBRA);
      doc.rect(M, y, W - 2 * M, rowH, "F");
    }
    stroke(LINE);
    doc.setLineWidth(0.2);
    doc.line(M, y + rowH, W - M, y + rowH);
    const ty = y + 4;
    // Réf.
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.8);
    color(TEXT);
    doc.text(opRef(p.num), X[0]! + 1.5, ty, { baseline: "middle" });
    // Type
    pill(OP_TYPES[p.type].label, hex(OP_TYPES[p.type].color), X[1]! + 1.5, ty, cols[1]!.w - 3);
    // Sujet / contexte / réponse
    let ly = ty;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.2);
    color(p.status === "CANCELLED" ? MUTED : TEXT);
    title.forEach((l) => { doc.text(l, X[2]! + 1.5, ly, { baseline: "middle" }); ly += LH; });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.3);
    color(MUTED);
    desc.forEach((l) => { doc.text(l, X[2]! + 1.5, ly, { baseline: "middle" }); ly += LH; });
    if (resp.length) {
      fill([16, 185, 129]);
      doc.rect(X[2]! + 1.5, ly - 1.8, 0.7, resp.length * LH - 0.2, "F");
      doc.setFont("helvetica", "italic");
      color([20, 110, 80]);
      resp.forEach((l) => { doc.text(l, X[2]! + 3.5, ly, { baseline: "middle" }); ly += LH; });
    }
    if (task) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(6.8);
      color(BLUE);
      doc.text(fit(`Tâche liée : ${task}`, sw), X[2]! + 1.5, ly, { baseline: "middle" });
    }
    // Soulevé par / Responsable
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    color(TEXT);
    doc.text(fit(p.raisedBy, cols[3]!.w - 3), X[3]! + 1.5, ty, { baseline: "middle" });
    doc.text(fit(input.ownerName(p) || "-", cols[4]!.w - 3), X[4]! + 1.5, ty, { baseline: "middle" });
    // Échéance
    const late = isOverdue(p, today);
    doc.setFont("helvetica", late ? "bold" : "normal");
    color(late ? [217, 119, 6] : TEXT);
    doc.text(fmt(p.dueDate) || "-", X[5]! + 1.5, ty, { baseline: "middle" });
    if (late && p.dueDate) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(6.5);
      doc.text(t(`${Math.round((Date.parse(today) - Date.parse(p.dueDate)) / 86_400_000)} j de retard`), X[5]! + 1.5, ty + LH, { baseline: "middle" });
    } else if (!isActive(p)) {
      doc.setFontSize(6.5);
      color(MUTED);
      doc.text(t(p.closedAt ? `clos le ${fmt(p.closedAt)}` : ""), X[5]! + 1.5, ty + LH, { baseline: "middle" });
    } else {
      doc.setFontSize(6.5);
      color(MUTED);
      doc.text(t(`ouvert depuis ${ageDays(p)} j`), X[5]! + 1.5, ty + LH, { baseline: "middle" });
    }
    // Priorité
    const pc = hex(OP_PRIORITY[p.priority].color);
    fill(pc);
    doc.circle(X[6]! + 2.5, ty, 1.1, "F");
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    color(TEXT);
    doc.text(t(OP_PRIORITY[p.priority].label), X[6]! + 4.6, ty, { baseline: "middle" });
    // Statut
    pill(OP_STATUS[p.status].label, hex(OP_STATUS[p.status].color), X[7]! + 1.5, ty, cols[7]!.w - 3);
    y += rowH;
  });
  if (!points.length) {
    doc.setFont("helvetica", "italic");
    doc.setFontSize(9);
    color(MUTED);
    doc.text(t("Aucun point ne correspond au filtre."), W / 2, y + 12, { align: "center" });
  }

  // ---- Pieds de page -----------------------------------------------------------------------
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    stroke(LINE);
    doc.setLineWidth(0.2);
    doc.line(M, H - M - 2, W - M, H - M - 2);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    color(MUTED);
    doc.text(t("DasoFlow · From ideas to execution. A Dasolabs product."), M, H - M + 1, { baseline: "middle" });
    doc.text(t(`${project.code} · Registre des points ouverts · Page ${i} / ${pages}`), W - M, H - M + 1, { align: "right", baseline: "middle" });
  }
  void page;
  doc.save(`${project.code || "projet"}-points-ouverts-${new Date().toISOString().slice(0, 10)}.pdf`.replace(/[^\w.-]+/g, "_"));
}
