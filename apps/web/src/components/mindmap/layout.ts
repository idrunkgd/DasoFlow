"use client";

import ELK, { type ElkNode } from "elkjs/lib/elk.bundled.js";

export type MindLayout = "horizontal" | "vertical" | "radial";

export interface LayoutInput {
  id: string;
  parentId: string | null;
  width: number;
  height: number;
}

const elk = new ELK();

let canvas: HTMLCanvasElement | null = null;
/** Largeur d'un libellé (police de l'interface), pour dimensionner les nœuds avant la mise en page. */
export function measureText(text: string, font = "500 13px 'DM Sans Variable', system-ui, sans-serif"): number {
  if (typeof document === "undefined") return text.length * 7;
  canvas ??= document.createElement("canvas");
  const ctx = canvas.getContext("2d")!;
  ctx.font = font;
  return ctx.measureText(text).width;
}

/** Calcule les positions (coin supérieur gauche) de tous les nœuds visibles. Ordre des frères conservé. */
export async function computeLayout(nodes: LayoutInput[], layout: MindLayout): Promise<Map<string, { x: number; y: number }>> {
  const graph: ElkNode = {
    id: "__graph",
    layoutOptions:
      layout === "radial"
        ? {
            "elk.algorithm": "radial",
            "elk.radial.compactor": "WEDGE_COMPACTION",
            "elk.spacing.nodeNode": "28",
            "elk.radial.radius": "190",
          }
        : {
            "elk.algorithm": "layered",
            "elk.direction": layout === "horizontal" ? "RIGHT" : "DOWN",
            "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
            "elk.layered.crossingMinimization.forceNodeModelOrder": "true",
            "elk.layered.nodePlacement.strategy": "BRANDES_KOEPF",
            "elk.layered.nodePlacement.bk.fixedAlignment": "BALANCED",
            "elk.layered.spacing.nodeNodeBetweenLayers": layout === "horizontal" ? "56" : "48",
            "elk.spacing.nodeNode": layout === "horizontal" ? "10" : "20",
            "elk.edgeRouting": "POLYLINE",
          },
    children: nodes.map((n) => ({ id: n.id, width: n.width, height: n.height })),
    edges: nodes.filter((n) => n.parentId).map((n) => ({ id: `e-${n.id}`, sources: [n.parentId!], targets: [n.id] })),
  };
  const res = await elk.layout(graph);
  const out = new Map<string, { x: number; y: number }>();
  for (const c of res.children ?? []) out.set(c.id, { x: c.x ?? 0, y: c.y ?? 0 });
  return out;
}
