"use client";

import { Handle, Position, type NodeProps } from "@xyflow/react";
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  ChevronRight,
  Cpu,
  Diamond,
  FileText,
  Flag,
  ShoppingCart,
  Shield,
  Star,
  Truck,
  Wrench,
  Zap,
} from "lucide-react";
import { memo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";

export const ICONS = { flag: Flag, star: Star, alert: AlertTriangle, done: CheckCircle2, tool: Wrench, cpu: Cpu, robot: Bot, safety: Shield, truck: Truck, doc: FileText, power: Zap } as const;
export type IconKey = keyof typeof ICONS;

export interface MindNodeData {
  [key: string]: unknown;
  label: string;
  isRoot: boolean;
  depth: number;
  color: string;
  icon: IconKey | null;
  selected: boolean;
  focused: boolean;
  editing: boolean;
  collapsed: boolean;
  childCount: number;
  match: boolean;
  details: boolean;
  isMilestone: boolean;
  critical: boolean;
  late: boolean;
  wbs: string;
  meta: { kind?: string; duration?: string; dates?: string; who?: string[]; status?: { name: string; color: string }; percent?: number; labels?: { name: string; color: string }[] };
  layout: "horizontal" | "vertical" | "radial";
  onToggle: (id: string) => void;
  /** Nœud « achat » (dépense rattachée à sa tâche parente). */
  purchase?: { amount: string; supplier?: string; date?: string; reference?: string; status: { label: string; color: string }; cancelled?: boolean };
  /** Somme des achats de la branche (mode projet) ; pour la racine : total / budget. */
  purchasesTotal?: string;
  overBudget?: boolean;
}

/**
 * Libellé tronqué à l'affichage : au survol, une bulle montre le texte complet
 * (uniquement s'il est réellement coupé). La bulle est rendue au-dessus de toute la page,
 * à taille lisible quel que soit le zoom du Mind Map.
 */
function TruncLabel({ text, placeholder, className, hidden, extra, wrap }: { text: string; placeholder: string; className: string; hidden?: boolean; extra?: string; wrap?: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  return (
    <>
      <span
        ref={ref}
        className={cn(className, wrap ? "whitespace-normal [overflow-wrap:anywhere] leading-[18px]" : "truncate", !text && "text-muted italic", hidden && "invisible")}
        onMouseEnter={() => {
          const el = ref.current;
          if (!el || !text || wrap || el.scrollWidth <= el.clientWidth + 1) return;
          const box = (el.closest("[data-node-id]") ?? el).getBoundingClientRect();
          setPos({ left: Math.min(box.left, window.innerWidth - 400), top: box.bottom + 6 > window.innerHeight - 60 ? box.top - 6 : box.bottom + 6 });
        }}
        onMouseLeave={() => setPos(null)}
      >
        {text || placeholder}
      </span>
      {pos &&
        createPortal(
          <span
            role="tooltip"
            className="pointer-events-none fixed z-[100] w-max max-w-[380px] whitespace-normal break-words rounded-md bg-[var(--ink)] px-2.5 py-1.5 text-[12.5px] font-medium leading-snug text-white shadow-[var(--shadow-pop)] dark:bg-surface-3 dark:text-fg"
            style={{ left: Math.max(8, pos.left), top: pos.top, transform: pos.top < (ref.current?.getBoundingClientRect().top ?? 0) ? "translateY(-100%)" : undefined }}
          >
            {text}
            {extra && <span className="block mt-0.5 text-[11px] font-normal opacity-75">{extra}</span>}
          </span>,
          document.body,
        )}
    </>
  );
}

function PurchaseNode({ id, d }: { id: string; d: MindNodeData }) {
  const p = d.purchase!;
  const src = d.layout === "horizontal" ? Position.Right : Position.Bottom;
  const tgt = d.layout === "horizontal" ? Position.Left : Position.Top;
  const hidden = "!opacity-0 !pointer-events-none !min-w-0 !min-h-0 !size-1 !border-0";
  return (
    <div
      className={cn(
        "relative rounded-full border border-dashed bg-surface pl-2 pr-3 py-1.5",
        d.selected && "ring-2 ring-[var(--brand)] ring-offset-1 ring-offset-[var(--bg)]",
        d.match && "outline outline-2 outline-[var(--warning)]",
      )}
      style={{ borderColor: `color-mix(in srgb, ${d.color} 70%, var(--border))`, background: `color-mix(in srgb, ${d.color} 6%, var(--surface))` }}
      data-node-id={id}
      data-kind="purchase"
    >
      <Handle type="target" position={tgt} className={hidden} />
      <div className={cn("flex items-center gap-1.5 min-w-0", p.cancelled && "opacity-60")} title={p.cancelled ? "Achat annulé : exclu des totaux" : undefined}>
        <span className="grid place-items-center size-[18px] rounded-full shrink-0 text-white" style={{ background: p.status.color }} title={p.status.label}>
          <ShoppingCart className="size-[11px]" />
        </span>
        <TruncLabel text={d.label} placeholder="Nouvel achat" className={cn("text-[12.5px] font-medium max-w-[200px]", p.cancelled && "line-through")} hidden={d.editing} wrap />
        <span className={cn("text-[12.5px] font-semibold tabular whitespace-nowrap", p.cancelled && "line-through")}>{p.amount}</span>
      </div>
      {d.details && (
        <div className="mt-0.5 pl-[24px] flex items-center gap-1.5 text-[10.5px] text-muted whitespace-nowrap">
          <span style={{ color: p.status.color }}>{p.status.label}</span>
          {p.date && <span>· {p.date}</span>}
          {p.supplier && <span>· {p.supplier}</span>}
          {p.reference && <span className="font-mono">· {p.reference}</span>}
        </div>
      )}
      <Handle type="source" position={src} className={hidden} />
    </div>
  );
}

function MindNodeImpl({ id, data }: NodeProps) {
  const d = data as MindNodeData;
  if (d.purchase) return <PurchaseNode id={id} d={d} />;
  const Icon = d.icon ? ICONS[d.icon] : null;
  const src = d.layout === "horizontal" ? Position.Right : d.layout === "vertical" ? Position.Bottom : Position.Bottom;
  const tgt = d.layout === "horizontal" ? Position.Left : d.layout === "vertical" ? Position.Top : Position.Top;
  const hidden = "!opacity-0 !pointer-events-none !min-w-0 !min-h-0 !size-1 !border-0";

  return (
    <div
      className={cn(
        "group relative rounded-[7px] border transition-shadow",
        d.isRoot ? "px-4 py-2.5 bg-[var(--ink)] text-white border-transparent dark:bg-[var(--brand)]" : "px-2.5 py-1.5 bg-surface",
        !d.isRoot && (d.depth === 1 ? "border-2" : "border"),
        d.selected && "ring-2 ring-[var(--brand)] ring-offset-1 ring-offset-[var(--bg)]",
        d.match && "outline outline-2 outline-[var(--warning)]",
      )}
      style={!d.isRoot ? { borderColor: d.depth === 1 ? d.color : `color-mix(in srgb, ${d.color} 45%, var(--border))` } : undefined}
      data-node-id={id}
    >
      <Handle type="target" position={tgt} className={hidden} />
      <div className="flex items-start gap-1.5 min-w-0 [&>svg]:mt-[3px] [&>span.shrink-0]:mt-[1px]">
        {d.isMilestone && <Diamond className="size-3 shrink-0" style={{ color: d.color }} fill="currentColor" />}
        {Icon && <Icon className="size-3.5 shrink-0" style={{ color: d.isRoot ? undefined : d.color }} />}
        <TruncLabel text={d.label} placeholder="Sans nom" className={cn("font-medium", d.isRoot ? "text-[14px]" : "text-[13px] max-w-[260px]")} hidden={d.editing} wrap={!d.isRoot} />
        {d.critical && d.details && !d.isRoot && <span className="size-1.5 rounded-full bg-[var(--bar-critical)] shrink-0" title="Critique" />}
        {d.late && !d.isRoot && <AlertTriangle className="size-3 text-warning shrink-0" aria-label="En retard" />}
        {d.purchasesTotal && (
          <span
            className={cn("chip h-[18px] px-1.5 text-[10.5px] font-semibold tabular shrink-0", d.isRoot ? "bg-white/15 text-white" : "bg-surface-2 text-fg-2", d.overBudget && "!bg-danger !text-white")}
            title={d.isRoot ? "Achats saisis / budget achats" : "Achats de la branche"}
          >
            <ShoppingCart className="size-3" /> {d.purchasesTotal}
          </span>
        )}
      </div>
      {d.details && !d.isRoot && (
        <div className="mt-1 flex items-center gap-1.5 text-[10.5px] text-muted whitespace-nowrap">
          {d.meta.kind && <span className="font-medium text-fg-2">{d.meta.kind}</span>}
          <span className="font-mono">{d.wbs}</span>
          {d.meta.duration && <span>· {d.meta.duration}</span>}
          {d.meta.dates && <span>· {d.meta.dates}</span>}
          {d.meta.status && (
            <span className="chip h-4 px-1 text-[10px]" style={{ background: `color-mix(in srgb, ${d.meta.status.color} 14%, transparent)`, color: d.meta.status.color }}>
              {d.meta.status.name}
            </span>
          )}
          {d.meta.who?.map((w) => (
            <span key={w} className="size-4 rounded-full bg-surface-3 grid place-items-center text-[8.5px] font-semibold text-fg-2">
              {w}
            </span>
          ))}
        </div>
      )}
      {d.details && !d.isRoot && d.meta.percent !== undefined && d.meta.percent > 0 && (
        <div className="absolute left-0 bottom-0 h-[2px] rounded-b" style={{ width: `${d.meta.percent}%`, background: d.color }} />
      )}
      {d.meta.labels && d.meta.labels.length > 0 && (
        <div className="mt-1 flex gap-1">
          {d.meta.labels.map((l) => (
            <span key={l.name} className="h-1.5 w-4 rounded-full" style={{ background: l.color }} title={l.name} />
          ))}
        </div>
      )}
      {d.childCount > 0 && !d.isRoot && (
        <button
          className={cn(
            "nodrag absolute grid place-items-center size-4 rounded-full border bg-surface text-[9px] font-semibold text-fg-2 hover:text-brand",
            d.layout === "horizontal" ? "-right-2 top-1/2 -translate-y-1/2" : "-bottom-2 left-1/2 -translate-x-1/2",
            !d.collapsed && "opacity-0 group-hover:opacity-100",
          )}
          style={{ borderColor: d.color }}
          onClick={(e) => {
            e.stopPropagation();
            d.onToggle(id);
          }}
          title={d.collapsed ? "Déployer" : "Replier"}
        >
          {d.collapsed ? d.childCount : <ChevronRight className={cn("size-3", d.layout !== "horizontal" && "rotate-90")} />}
        </button>
      )}
      <Handle type="source" position={src} className={hidden} />
    </div>
  );
}

export const MindNode = memo(MindNodeImpl);
