"use client";

import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";

export interface TabDef {
  seg: string;
  label: string;
  icon: React.ComponentType<{ strokeWidth?: number; className?: string }>;
}

/**
 * Onglets de projet lisibles : les onglets qui ne tiennent pas dans la largeur passent dans un menu « Plus »
 * (l'onglet actif reste toujours visible).
 */
export function ProjectTabs({ tabs, active, hrefOf }: { tabs: TabDef[]; active: string; hrefOf: (seg: string) => string }) {
  const navRef = useRef<HTMLElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState<number>(tabs.length);
  const [menu, setMenu] = useState<{ right: number; top: number } | null>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  /** Trait de l'onglet actif (glisse d'un onglet à l'autre) et halo de survol (suit la souris). */
  const [ink, setInk] = useState<{ left: number; width: number } | null>(null);
  const [hover, setHover] = useState<{ left: number; width: number } | null>(null);

  useLayoutEffect(() => {
    const nav = navRef.current;
    const meas = measureRef.current;
    if (!nav || !meas) return;
    const compute = () => {
      const widths = [...meas.children].map((c) => (c as HTMLElement).offsetWidth);
      const more = 110;
      const avail = nav.clientWidth - 8;
      const total = widths.reduce((a, b) => a + b + 2, 0);
      if (total <= avail) return setVisible(tabs.length);
      let used = more;
      let n = 0;
      // L'onglet actif est toujours compté comme visible.
      const ai = tabs.findIndex((t) => t.seg === active);
      if (ai >= 0) used += widths[ai]! + 2;
      for (let i = 0; i < tabs.length; i++) {
        if (i === ai) continue;
        if (used + widths[i]! + 2 > avail) break;
        used += widths[i]! + 2;
        n++;
      }
      setVisible(n + (ai >= 0 ? 1 : 0));
    };
    compute();
    const ro = new ResizeObserver(compute);
    ro.observe(nav);
    return () => ro.disconnect();
  }, [tabs, active]);

  useLayoutEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const place = () => {
      const el = nav.querySelector<HTMLElement>('[aria-current="page"], [data-more-active="true"]');
      const next = el ? { left: el.offsetLeft, width: el.offsetWidth } : null;
      setInk((cur) => (cur?.left === next?.left && cur?.width === next?.width ? cur : next));
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(nav);
    return () => ro.disconnect();
  }, [active, visible, tabs]);

  useLayoutEffect(() => {
    if (!menu) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenu(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menu]);

  // Onglets affichés : les premiers dans l'ordre, plus l'actif s'il serait sinon caché.
  const ai = tabs.findIndex((t) => t.seg === active);
  let shown = tabs.slice(0, visible);
  if (ai >= visible && visible > 0) shown = [...tabs.slice(0, visible - 1), tabs[ai]!];
  const hidden = tabs.filter((t) => !shown.includes(t));

  const onEnter = (e: React.MouseEvent<HTMLElement>) => setHover({ left: e.currentTarget.offsetLeft, width: e.currentTarget.offsetWidth });
  const item = (t: TabDef) => (
    <Link key={t.seg} href={hrefOf(t.seg)} aria-current={t.seg === active ? "page" : undefined} className="df-tab" onMouseEnter={onEnter}>
      <span className="df-tab-icon">
        <t.icon strokeWidth={1.9} />
      </span>
      {t.label}
    </Link>
  );

  return (
    <>
      <nav ref={navRef} className="df-tabs" aria-label="Vues du projet" onMouseLeave={() => setHover(null)}>
        <span aria-hidden className="df-tab-hover" style={hover ? { transform: `translateX(${hover.left}px)`, width: hover.width, opacity: 1 } : { opacity: 0, width: hover ?? 0 }} />
        <span aria-hidden className="df-tab-ink" style={ink ? { transform: `translateX(${ink.left}px)`, width: ink.width, opacity: 1 } : { opacity: 0 }} />
        {shown.map(item)}
        {hidden.length > 0 && (
          <button
            ref={moreRef}
            onMouseEnter={onEnter}
            data-more-active={hidden.some((t) => t.seg === active) || undefined}
            className={cn("df-tab", hidden.some((t) => t.seg === active) && "text-brand")}
            aria-haspopup="menu"
            aria-expanded={!!menu}
            onClick={() => {
              const r = moreRef.current!.getBoundingClientRect();
              setMenu(menu ? null : { right: window.innerWidth - r.right, top: r.bottom + 4 });
            }}
          >
            Plus <span className="tabular text-muted">({hidden.length})</span>
            <ChevronDown className={cn("transition-transform duration-200", menu && "rotate-180")} />
          </button>
        )}
        {/* Mesure hors écran de la largeur naturelle de chaque onglet */}
        <div ref={measureRef} aria-hidden className="absolute left-0 top-0 flex invisible pointer-events-none -z-10 [&>*]:shrink-0">
          {tabs.map((t) => (
            <span key={t.seg} className="df-tab">
              <span className="df-tab-icon">
                <t.icon strokeWidth={1.9} />
              </span>
              {t.label}
            </span>
          ))}
        </div>
      </nav>
      {menu &&
        createPortal(
          <>
            <div className="fixed inset-0 z-[60]" onClick={() => setMenu(null)} />
            <div role="menu" className="fixed z-[61] panel shadow-[var(--shadow-pop)] p-1.5 min-w-[220px] animate-in" style={{ right: menu.right, top: menu.top }}>
              {hidden.map((t) => (
                <Link
                  key={t.seg}
                  role="menuitem"
                  href={hrefOf(t.seg)}
                  onClick={() => setMenu(null)}
                  className={cn("nav-item px-3", t.seg === active && "bg-brand-soft text-brand")}
                >
                  <t.icon strokeWidth={1.8} />
                  {t.label}
                </Link>
              ))}
            </div>
          </>,
          document.body,
        )}
    </>
  );
}
