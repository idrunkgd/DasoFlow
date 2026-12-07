"use client";

import { C, SLIDE_H, SLIDE_W, type Cell, type Slide } from "./slides";

/** 1280 px = 13,333 pouces (format 16:9 « grand écran » de PowerPoint). */
const IN = (px: number) => Math.round((px / 96) * 1000) / 1000;
const PT = (px: number) => Math.round(px * 0.75 * 10) / 10;
const hex = (c: string) => c.replace("#", "").toUpperCase();
const FONT = "Calibri";

export function reportFileName(code: string, name: string, date: string, ext: string) {
  const base = `${code || name}`.replace(/[^\p{L}\p{N}_-]+/gu, "_").replace(/^_+|_+$/g, "") || "Projet";
  return `${base}_Rapport_statut_${date}.${ext}`;
}

/** Export PowerPoint : formes, textes et tableaux natifs, donc entièrement modifiables. */
export async function exportPptx(slides: Slide[], meta: { title: string; author: string; fileName: string }) {
  const { default: PptxGenJS } = await import("pptxgenjs");
  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_WIDE";
  pptx.title = meta.title;
  pptx.author = meta.author;
  pptx.company = "DasoFlow";
  for (const s of slides) {
    const sl = pptx.addSlide();
    sl.background = { color: hex(s.dark ? C.ink : C.white) };
    for (const p of s.prims) {
      switch (p.t) {
        case "rect": {
          const rounded = !!p.radius;
          sl.addShape(rounded ? pptx.ShapeType.roundRect : pptx.ShapeType.rect, {
            x: IN(p.x),
            y: IN(p.y),
            w: IN(p.w),
            h: IN(p.h),
            fill: p.fill ? { color: hex(p.fill) } : { type: "none" },
            line: p.line ? { color: hex(p.line), width: 1.1 } : { type: "none" },
            rectRadius: rounded ? Math.min(0.5, (p.radius ?? 0) / Math.max(1, Math.min(p.w, p.h))) : undefined,
          });
          break;
        }
        case "ellipse":
          sl.addShape(pptx.ShapeType.ellipse, { x: IN(p.x), y: IN(p.y), w: IN(p.w), h: IN(p.h), fill: { color: hex(p.fill) }, line: { type: "none" } });
          break;
        case "diamond":
          sl.addShape(pptx.ShapeType.diamond, { x: IN(p.x), y: IN(p.y), w: IN(p.w), h: IN(p.h), fill: { color: hex(p.fill) }, line: { type: "none" } });
          break;
        case "line":
          sl.addShape(pptx.ShapeType.line, {
            x: IN(Math.min(p.x1, p.x2)),
            y: IN(Math.min(p.y1, p.y2)),
            w: IN(Math.abs(p.x2 - p.x1)),
            h: IN(Math.abs(p.y2 - p.y1)),
            line: { color: hex(p.color), width: (p.width ?? 1) * 0.75, dashType: p.dash ? "dash" : "solid" },
          });
          break;
        case "text":
          if (!p.text) break;
          sl.addText(p.text, {
            x: IN(p.x),
            y: IN(p.y),
            w: IN(p.w),
            h: IN(p.h),
            fontFace: FONT,
            fontSize: PT(p.size),
            color: hex(p.color ?? C.ink),
            bold: !!p.bold,
            italic: !!p.italic,
            align: p.align ?? "left",
            valign: p.valign ?? "top",
            margin: 0,
            fit: "none",
            lineSpacingMultiple: 1.05,
          });
          break;
        case "table": {
          const cell = (c: Cell) => (typeof c === "string" ? { text: c } : c);
          const head = p.cols.map((c) => ({ text: c.label, options: { bold: true, color: hex(C.muted), fill: { color: hex(C.head) }, align: c.align ?? "left" } }));
          const body = p.rows.map((r, ri) =>
            r.map((raw, ci) => {
              const c = cell(raw);
              return {
                text: c.text,
                options: { bold: !!c.bold, color: hex(c.color ?? C.ink), fill: { color: hex(c.fill ?? (ri % 2 ? "#FAFAFC" : C.white)) }, align: p.cols[ci]?.align ?? "left" },
              };
            }),
          );
          sl.addTable([head, ...body] as Parameters<typeof sl.addTable>[0], {
            x: IN(p.x),
            y: IN(p.y),
            w: IN(p.cols.reduce((s, c) => s + c.w, 0)),
            colW: p.cols.map((c) => IN(c.w)),
            rowH: IN(p.rowH),
            fontFace: FONT,
            fontSize: PT(p.size),
            valign: "middle",
            border: { type: "solid", pt: 0.75, color: hex(C.line) },
            margin: [0.03, 0.08, 0.03, 0.08],
          });
          break;
        }
      }
    }
  }
  await pptx.writeFile({ fileName: meta.fileName });
}

/** Export PDF : chaque slide de l'aperçu est photographiée à sa taille réelle (rendu identique à l'écran). */
export async function exportPdf(nodes: HTMLElement[], fileName: string) {
  const [{ toPng }, { jsPDF }] = await Promise.all([import("html-to-image"), import("jspdf")]);
  const doc = new jsPDF({ orientation: "landscape", unit: "px", format: [SLIDE_W, SLIDE_H], hotfixes: ["px_scaling"], compress: true });
  for (let i = 0; i < nodes.length; i++) {
    const png = await toPng(nodes[i]!, { width: SLIDE_W, height: SLIDE_H, pixelRatio: 2, backgroundColor: "#ffffff", style: { transform: "none" } });
    if (i > 0) doc.addPage([SLIDE_W, SLIDE_H], "landscape");
    doc.addImage(png, "PNG", 0, 0, SLIDE_W, SLIDE_H, undefined, "FAST");
  }
  doc.save(fileName);
}
