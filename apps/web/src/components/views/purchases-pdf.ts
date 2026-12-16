/**
 * Export PDF des achats (A4 paysage) : en-tête au nom du projet, indicateurs budgétaires,
 * graphiques (dépenses par mois avec cumul et budget, répartition par lot), tableau paginé
 * avec tranches de facturation, total et pied de page numéroté.
 */
import { pdfText } from "@/components/gantt/gantt-pdf";
import { PURCHASE_STATUS, type PurchaseDTO } from "@/lib/model";
import { effectiveAmount, formatMoney, installmentLines, type PurchaseSummary } from "@/lib/purchases";

type RGB = [number, number, number];
const NAVY: RGB = [32, 32, 55];
const BLUE: RGB = [52, 52, 232];
const BLUE_LIGHT: RGB = [190, 190, 246];
const GREEN: RGB = [14, 159, 110];
const ORANGE: RGB = [217, 119, 6];
const RED: RGB = [229, 72, 77];
const TEXT: RGB = [32, 32, 55];
const MUTED: RGB = [110, 110, 130];
const LINE: RGB = [222, 222, 232];
const ZEBRA: RGB = [248, 248, 252];
const hex = (h: string): RGB => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const tint = (c: RGB, a: number): RGB => c.map((v) => Math.round(255 - (255 - v) * a)) as RGB;
const fmt = (iso: string | null | undefined) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "");
const MONTHS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];

export interface PurchasesPdfInput {
  project: { code: string; name: string; clientName: string | null; currency: string };
  /** Achats à lister (filtres et tri de l'écran appliqués). */
  purchases: PurchaseDTO[];
  /** Synthèse de TOUS les achats du projet (indicateurs et graphiques). */
  summary: PurchaseSummary;
  byLot: { label: string; amount: number }[];
  taskLabel: (p: PurchaseDTO) => string;
  /** Description du filtre appliqué (vide = tous les achats). */
  scope: string;
}

export async function exportPurchasesPdf(input: PurchasesPdfInput) {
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
  const { project, summary, purchases } = input;
  const money = (n: number, compact = false) => t(formatMoney(n, project.currency, { compact }));
  const editedOn = new Intl.DateTimeFormat("fr-BE", { day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date());

  // ---- En-tête ----------------------------------------------------------------------------
  const BAND = 26;
  const drawBand = (first: boolean) => {
    const h = first ? BAND : 13;
    fill(NAVY);
    doc.rect(0, 0, W, h, "F");
    fill(BLUE);
    doc.rect(0, h, W, 1.2, "F");
    doc.circle(M + 5, h / 2, first ? 5.5 : 4, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(first ? 15 : 11);
    color([255, 255, 255]);
    doc.text("d", M + 5, h / 2 + 0.3, { align: "center", baseline: "middle" });
    if (first) {
      doc.setFontSize(17);
      doc.text(t("Achats et budget"), M + 14, 10, { baseline: "middle" });
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9.5);
      color([200, 200, 232]);
      doc.text(fit(`${project.code}  ·  ${project.name}${project.clientName ? `  ·  ${project.clientName}` : ""}`, W - 2 * M - 80), M + 14, 18.5, { baseline: "middle" });
      doc.setFontSize(8.5);
      doc.text(t(`Montants hors taxes · ${project.currency}`), W - M, 10, { align: "right", baseline: "middle" });
      doc.text(t(`Édité le ${editedOn}`), W - M, 18.5, { align: "right", baseline: "middle" });
    } else {
      doc.setFontSize(10.5);
      doc.text(fit(`Achats et budget  ·  ${project.code} - ${project.name}`, W - 2 * M - 40), M + 12, h / 2, { baseline: "middle" });
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      color([200, 200, 232]);
      doc.text(t(`Édité le ${editedOn}`), W - M, h / 2, { align: "right", baseline: "middle" });
    }
    return h + 1.2;
  };

  // ---- Indicateurs -------------------------------------------------------------------------
  const drawKpis = (y: number) => {
    const b = summary.budget;
    const kpis: [string, string, RGB, string?][] = [
      ["Budget achats", b === null ? "Non défini" : money(b), NAVY],
      ["Total des achats", money(summary.total), BLUE, summary.usedRatio !== null ? `${Math.round(summary.usedRatio * 100)} % du budget` : undefined],
      ["Engagé", money(summary.committed), GREEN, "commandé, reçu, facturé"],
      ["Prévu", money(summary.planned), MUTED, "pas encore commandé"],
      ["Déjà facturé", money(summary.invoiced), NAVY],
      [
        summary.overBudget ? "Dépassement" : "Reste disponible",
        summary.remaining === null ? "-" : money(Math.abs(summary.remaining)),
        summary.overBudget ? RED : GREEN,
        summary.cancelled.count ? `${summary.cancelled.count} achat${summary.cancelled.count > 1 ? "s" : ""} annulé${summary.cancelled.count > 1 ? "s" : ""}` : undefined,
      ],
    ];
    const gap = 2.6;
    const w = (W - 2 * M - gap * (kpis.length - 1)) / kpis.length;
    kpis.forEach(([label, v, c, sub], i) => {
      const x = M + i * (w + gap);
      fill(tint(c, 0.08));
      stroke(tint(c, 0.35));
      doc.setLineWidth(0.25);
      doc.roundedRect(x, y, w, 15, 1.5, 1.5, "FD");
      fill(c);
      doc.rect(x, y + 1.5, 0.9, 12, "F");
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.5);
      color(MUTED);
      doc.text(t(label), x + 4, y + 3.6, { baseline: "middle" });
      doc.setFont("helvetica", "bold");
      doc.setFontSize(12.5);
      color(c);
      doc.text(fit(v, w - 6), x + 4, y + 8.6, { baseline: "middle" });
      if (sub) {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(6.8);
        color(MUTED);
        doc.text(fit(sub, w - 6), x + 4, y + 12.6, { baseline: "middle" });
      }
    });
    y += 18;
    // Jauge d'utilisation du budget
    if (summary.budget) {
      const total = Math.max(summary.budget, summary.total);
      const bw = W - 2 * M;
      fill([236, 236, 244]);
      doc.roundedRect(M, y, bw, 3, 1.5, 1.5, "F");
      const cw = (Math.min(summary.committed, total) / total) * bw;
      const tw = (Math.min(summary.total, total) / total) * bw;
      fill(BLUE_LIGHT);
      if (tw > 0.5) doc.roundedRect(M, y, tw, 3, 1.5, 1.5, "F");
      fill(summary.overBudget ? RED : BLUE);
      if (cw > 0.5) doc.roundedRect(M, y, cw, 3, 1.5, 1.5, "F");
      const bx = M + (summary.budget / total) * bw;
      stroke(NAVY);
      doc.setLineWidth(0.5);
      doc.line(bx, y - 1, bx, y + 4);
      y += 5;
    }
    return y;
  };

  // ---- Graphiques --------------------------------------------------------------------------
  const drawCharts = (y: number) => {
    const ch = 52;
    const leftW = (W - 2 * M) * 0.62;
    const rightX = M + leftW + 6;
    const rightW = W - M - rightX;
    // Cadre et titre
    const frame = (x: number, w: number, title: string, sub: string) => {
      stroke(LINE);
      doc.setLineWidth(0.25);
      doc.roundedRect(x, y, w, ch, 1.5, 1.5, "S");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.5);
      color(NAVY);
      doc.text(t(title), x + 3, y + 4.5, { baseline: "middle" });
      doc.setFont("helvetica", "normal");
      doc.setFontSize(6.8);
      color(MUTED);
      doc.text(fit(sub, w - 6), x + 3, y + 8.3, { baseline: "middle" });
    };
    frame(M, leftW, "Dépenses par mois et cumul", "Barres : engagé (foncé) et prévu (clair) par mois de sortie · ligne : cumul · tirets : budget");
    frame(rightX, rightW, "Répartition par lot", "Montant total HT par lot (achats annulés : part facturée)");

    // Dépenses par mois
    const months = summary.months;
    const px = M + 14, pw = leftW - 18, py = y + 12, ph = ch - 20;
    if (months.length) {
      const maxBar = Math.max(...months.map((m) => m.amount), 1);
      const maxCum = Math.max(months[months.length - 1]!.cumulative, summary.budget ?? 0, 1);
      // Axe gauche (cumul) : graduations
      doc.setFontSize(6);
      color(MUTED);
      stroke([236, 236, 244]);
      doc.setLineWidth(0.2);
      for (let k = 0; k <= 4; k++) {
        const v = (maxCum * k) / 4;
        const gy = py + ph - (v / maxCum) * ph;
        doc.line(px, gy, px + pw, gy);
        doc.text(money(v, true), px - 1.5, gy, { align: "right", baseline: "middle" });
      }
      const slot = pw / months.length;
      const bw = Math.max(1.2, Math.min(8, slot * 0.6));
      months.forEach((m, i) => {
        const cx = px + slot * (i + 0.5);
        const hTot = (m.amount / maxBar) * ph * 0.55;
        const hCom = (m.committed / maxBar) * ph * 0.55;
        fill(BLUE_LIGHT);
        if (hTot > 0.2) doc.rect(cx - bw / 2, py + ph - hTot, bw, hTot, "F");
        fill(BLUE);
        if (hCom > 0.2) doc.rect(cx - bw / 2, py + ph - hCom, bw, hCom, "F");
        const every = Math.ceil(months.length / 14);
        if (i % every === 0) {
          const [yy, mm] = m.month.split("-");
          doc.setFontSize(6);
          color(MUTED);
          doc.text(t(`${MONTHS[Number(mm) - 1]} ${yy!.slice(2)}`), cx, py + ph + 3, { align: "center", baseline: "middle" });
        }
      });
      // Cumul
      stroke(NAVY);
      doc.setLineWidth(0.6);
      let prev: [number, number] | null = null;
      months.forEach((m, i) => {
        const p: [number, number] = [px + slot * (i + 0.5), py + ph - (m.cumulative / maxCum) * ph];
        if (prev) doc.line(prev[0], prev[1], p[0], p[1]);
        fill(NAVY);
        doc.circle(p[0], p[1], 0.55, "F");
        prev = p;
      });
      // Budget
      if (summary.budget) {
        const by = py + ph - (summary.budget / maxCum) * ph;
        stroke(summary.overBudget ? RED : GREEN);
        doc.setLineWidth(0.4);
        doc.setLineDashPattern([1.2, 1], 0);
        doc.line(px, by, px + pw, by);
        doc.setLineDashPattern([], 0);
        doc.setFontSize(6.2);
        color(summary.overBudget ? RED : GREEN);
        doc.text(t(`Budget ${money(summary.budget, true)}`), px + 1, by - 1.4, { baseline: "middle" });
      }
      if (summary.undated > 0) {
        doc.setFontSize(6.2);
        color(MUTED);
        doc.text(t(`Dont ${money(summary.undated)} sans date (absents du graphique).`), px, y + ch - 2.2, { baseline: "middle" });
      }
    } else {
      doc.setFont("helvetica", "italic");
      doc.setFontSize(8);
      color(MUTED);
      doc.text(t("Aucun achat daté."), M + leftW / 2, y + ch / 2, { align: "center", baseline: "middle" });
    }

    // Répartition par lot
    const lots = input.byLot.slice(0, 8);
    const max = Math.max(...lots.map((l) => l.amount), 1);
    let ly = y + 13;
    const lh = Math.min(4.8, (ch - 16) / Math.max(lots.length, 1));
    lots.forEach((l) => {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(6.8);
      color(TEXT);
      const amt = money(l.amount);
      const aw = doc.getTextWidth(amt);
      doc.text(fit(l.label, rightW - 8 - aw), rightX + 3, ly, { baseline: "middle" });
      doc.setFont("helvetica", "bold");
      doc.text(amt, rightX + rightW - 3, ly, { align: "right", baseline: "middle" });
      fill([236, 236, 244]);
      doc.rect(rightX + 3, ly + 1.3, rightW - 6, 1.3, "F");
      fill(BLUE);
      doc.rect(rightX + 3, ly + 1.3, Math.max(0.6, ((rightW - 6) * l.amount) / max), 1.3, "F");
      ly += lh;
    });
    if (input.byLot.length > lots.length) {
      doc.setFontSize(6.2);
      color(MUTED);
      doc.text(t(`+ ${input.byLot.length - lots.length} autre(s) lot(s)`), rightX + 3, y + ch - 2.2, { baseline: "middle" });
    }
    return y + ch + 4;
  };

  // ---- Tableau -----------------------------------------------------------------------------
  const cols = [
    { label: "Date", w: 19 },
    { label: "Libellé et tranches de facturation", w: 96 },
    { label: "Fournisseur", w: 36 },
    { label: "Référence", w: 28 },
    { label: "Rattaché à", w: 46 },
    { label: "Statut", w: 22 },
    { label: "Montant HT", w: 30, right: true },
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
    cols.forEach((c, i) =>
      c.right ? doc.text(t(c.label), X[i]! + c.w - 1.5, y + HEAD_H / 2, { align: "right", baseline: "middle" }) : doc.text(t(c.label), X[i]! + 1.5, y + HEAD_H / 2, { baseline: "middle" }),
    );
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

  const LH = 3.4;
  let y = drawBand(true);
  y = drawKpis(y + 5);
  y = drawCharts(y);
  // Titre de la liste + filtre
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  color(NAVY);
  doc.text(t(`Liste des achats (${purchases.length})`), M, y + 2, { baseline: "middle" });
  if (input.scope) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    color(MUTED);
    doc.text(fit(`Filtre : ${input.scope}`, W - 2 * M - 60), W - M, y + 2, { align: "right", baseline: "middle" });
  }
  y += 5;
  const bottom = H - M - 6;
  if (y + HEAD_H + 12 > bottom) {
    doc.addPage();
    y = drawBand(false) + 4;
  }
  y = drawHead(y);

  purchases.forEach((p, idx) => {
    const cancelled = p.status === "CANCELLED";
    const sw = cols[1]!.w - 3;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    const title = doc.splitTextToSize(t(p.name || "Sans libellé"), sw) as string[];
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.8);
    const inst = installmentLines(p).map((l) => `${l.label ? `${l.label} : ` : ""}${l.percent} % = ${formatMoney(l.amount, project.currency)}${l.date ? ` le ${fmt(l.date)}` : ""}${l.invoiced ? " (facturée)" : ""}`);
    const instLines = inst.length ? (doc.splitTextToSize(t(`Tranches : ${inst.join(" · ")}`), sw) as string[]).slice(0, 4) : [];
    const notes = p.notes ? (doc.splitTextToSize(t(p.notes), sw) as string[]).slice(0, 3) : [];
    const task = input.taskLabel(p);
    doc.setFontSize(7.3);
    const taskLines = (doc.splitTextToSize(t(task || "Projet"), cols[4]!.w - 3) as string[]).slice(0, 3);
    const lines = Math.max(title.length + instLines.length + notes.length, taskLines.length);
    const rowH = Math.max(8, lines * LH + 3.5);
    if (y + rowH > bottom) {
      doc.addPage();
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
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    color(p.date ? TEXT : MUTED);
    doc.text(p.date ? fmt(p.date) : t("Sans date"), X[0]! + 1.5, ty, { baseline: "middle" });
    // Libellé, tranches, notes
    let ly = ty;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    color(cancelled ? MUTED : TEXT);
    title.forEach((l) => {
      doc.text(l, X[1]! + 1.5, ly, { baseline: "middle" });
      if (cancelled) {
        stroke(MUTED);
        doc.setLineWidth(0.2);
        doc.line(X[1]! + 1.5, ly, X[1]! + 1.5 + doc.getTextWidth(l), ly);
      }
      ly += LH;
    });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.8);
    color(BLUE);
    instLines.forEach((l) => { doc.text(l, X[1]! + 1.5, ly, { baseline: "middle" }); ly += LH; });
    doc.setFont("helvetica", "italic");
    color(MUTED);
    notes.forEach((l) => { doc.text(l, X[1]! + 1.5, ly, { baseline: "middle" }); ly += LH; });
    // Fournisseur, référence, rattachement
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.3);
    color(TEXT);
    doc.text(fit(p.supplier || "-", cols[2]!.w - 3), X[2]! + 1.5, ty, { baseline: "middle" });
    doc.text(fit(p.reference || "-", cols[3]!.w - 3), X[3]! + 1.5, ty, { baseline: "middle" });
    color(task ? TEXT : MUTED);
    taskLines.forEach((l, i) => doc.text(l, X[4]! + 1.5, ty + i * LH, { baseline: "middle" }));
    // Statut
    const st = PURCHASE_STATUS.find((s) => s.v === p.status)!;
    pill(st.label, hex(st.color), X[5]! + 1.5, ty, cols[5]!.w - 3);
    // Montant
    const right = X[6]! + cols[6]!.w - 1.5;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    color(cancelled ? MUTED : TEXT);
    doc.text(money(effectiveAmount(p)), right, ty, { align: "right", baseline: "middle" });
    if (cancelled) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(6.5);
      const o = t(`offre ${formatMoney(p.amount, project.currency)}`);
      doc.text(o, right, ty + LH, { align: "right", baseline: "middle" });
      stroke(MUTED);
      doc.line(right - doc.getTextWidth(o), ty + LH, right, ty + LH);
    }
    y += rowH;
  });

  if (!purchases.length) {
    doc.setFont("helvetica", "italic");
    doc.setFontSize(9);
    color(MUTED);
    doc.text(t("Aucun achat ne correspond au filtre."), W / 2, y + 10, { align: "center" });
    y += 16;
  } else {
    // Total de la liste
    if (y + 9 > bottom) {
      doc.addPage();
      y = drawBand(false) + 4;
    }
    const tot = purchases.reduce((s, p) => s + effectiveAmount(p), 0);
    fill([238, 238, 248]);
    doc.rect(M, y, W - 2 * M, 8, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    color(NAVY);
    doc.text(t(`Total ${input.scope ? "de la sélection" : "des achats"} (${purchases.length})`), X[1]! + 1.5, y + 4, { baseline: "middle" });
    doc.text(money(tot), X[6]! + cols[6]!.w - 1.5, y + 4, { align: "right", baseline: "middle" });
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
    doc.text(t(`${project.code} · Achats et budget · Page ${i} / ${pages}`), W - M, H - M + 1, { align: "right", baseline: "middle" });
  }
  doc.save(`${project.code || "projet"}-achats-${new Date().toISOString().slice(0, 10)}.pdf`.replace(/[^\w.-]+/g, "_"));
}
