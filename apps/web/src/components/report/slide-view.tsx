"use client";

import { forwardRef } from "react";
import { C, SLIDE_H, SLIDE_W, type Cell, type Prim, type Slide } from "./slides";

const FONT = "'DM Sans Variable', 'DM Sans', system-ui, sans-serif";

function cellOf(c: Cell) {
  return typeof c === "string" ? { text: c } : c;
}

function PrimView({ p }: { p: Prim }) {
  switch (p.t) {
    case "rect":
      return <div style={{ position: "absolute", left: p.x, top: p.y, width: p.w, height: p.h, background: p.fill ?? "transparent", border: p.line ? `1.5px solid ${p.line}` : undefined, borderRadius: p.radius ?? 0, boxSizing: "border-box" }} />;
    case "ellipse":
      return <div style={{ position: "absolute", left: p.x, top: p.y, width: p.w, height: p.h, background: p.fill, borderRadius: "50%" }} />;
    case "diamond":
      return <div style={{ position: "absolute", left: p.x, top: p.y, width: p.w, height: p.h, background: p.fill, clipPath: "polygon(50% 0, 100% 50%, 50% 100%, 0 50%)" }} />;
    case "line": {
      const horizontal = p.y1 === p.y2;
      const w = p.width ?? 1;
      return (
        <div
          style={{
            position: "absolute",
            left: horizontal ? Math.min(p.x1, p.x2) : p.x1 - w / 2,
            top: horizontal ? p.y1 - w / 2 : Math.min(p.y1, p.y2),
            width: horizontal ? Math.abs(p.x2 - p.x1) : 0,
            height: horizontal ? 0 : Math.abs(p.y2 - p.y1),
            [horizontal ? "borderTop" : "borderLeft"]: `${w}px ${p.dash ? "dashed" : "solid"} ${p.color}`,
          }}
        />
      );
    }
    case "text":
      return (
        <div
          style={{
            position: "absolute",
            left: p.x,
            top: p.y,
            width: p.w,
            height: p.h,
            display: "flex",
            flexDirection: "column",
            justifyContent: p.valign === "middle" ? "center" : p.valign === "bottom" ? "flex-end" : "flex-start",
            textAlign: p.align ?? "left",
            fontSize: p.size,
            lineHeight: 1.3,
            fontWeight: p.bold ? 700 : 400,
            fontStyle: p.italic ? "italic" : undefined,
            color: p.color ?? C.ink,
            whiteSpace: "pre-wrap",
            overflow: "hidden",
            overflowWrap: "anywhere",
          }}
        >
          {p.text}
        </div>
      );
    case "table":
      return (
        <table style={{ position: "absolute", left: p.x, top: p.y, borderCollapse: "collapse", tableLayout: "fixed", width: p.cols.reduce((s, c) => s + c.w, 0), fontSize: p.size }}>
          <colgroup>
            {p.cols.map((c, i) => (
              <col key={i} style={{ width: c.w }} />
            ))}
          </colgroup>
          <thead>
            <tr style={{ height: p.rowH }}>
              {p.cols.map((c, i) => (
                <th key={i} style={{ background: C.head, color: C.muted, fontWeight: 700, textAlign: c.align ?? "left", padding: "0 8px", border: `1px solid ${C.line}`, whiteSpace: "nowrap", overflow: "hidden" }}>
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {p.rows.map((r, ri) => (
              <tr key={ri} style={{ height: p.rowH }}>
                {r.map((raw, ci) => {
                  const c = cellOf(raw);
                  return (
                    <td
                      key={ci}
                      style={{
                        textAlign: p.cols[ci]?.align ?? "left",
                        padding: "0 8px",
                        border: `1px solid ${C.line}`,
                        color: c.color ?? C.ink,
                        fontWeight: c.bold ? 700 : 400,
                        background: c.fill ?? (ri % 2 ? "#FAFAFC" : C.white),
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                    >
                      {c.text}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      );
  }
}

/** Slide rendue à sa taille réelle (1280 × 720) ; l'aperçu la met à l'échelle par CSS. */
export const SlideView = forwardRef<HTMLDivElement, { slide: Slide }>(function SlideView({ slide }, ref) {
  return (
    <div ref={ref} data-slide={slide.key} style={{ position: "relative", width: SLIDE_W, height: SLIDE_H, background: C.white, overflow: "hidden", fontFamily: FONT, color: C.ink }}>
      {slide.prims.map((p, i) => (
        <PrimView key={i} p={p} />
      ))}
    </div>
  );
});
