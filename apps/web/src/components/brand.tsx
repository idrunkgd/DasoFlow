/** Pictogramme « d » Dasolabs (charte officielle), en couleur courante pour les thèmes clair/sombre. */
export function DasolabsMark({ className, title = "Dasolabs" }: { className?: string; title?: string }) {
  return (
    <svg viewBox="0 0 400 500" className={className} role="img" aria-label={title} fill="currentColor">
      <path d="M208.6,352.8c29.2-4.7,48.9-32.2,44.2-61.4c-4.7-29.2-32.2-48.9-61.4-44.2s-48.9,32.2-44.2,61.4C152,337.7,179.4,357.5,208.6,352.8z" />
      <path d="M400,301.6c0-0.5,0-1.1,0-1.6s0-1.1,0-1.6V14.2c0-11.7-13.2-18.3-22.6-11.4c-40,29.2-68.7,72.9-78.4,123.4c-29.2-16.6-63-26.2-99-26.2C89.5,100,0,189.5,0,300s89.5,200,200,200s194.5-84.1,199.8-189.9c0.2-1,0.2-1.9,0.2-3V301.6z M200,413.5c-62.7,0-113.5-50.8-113.5-113.5S137.3,186.5,200,186.5S313.5,237.3,313.5,300S262.7,413.5,200,413.5z" />
    </svg>
  );
}

export function DasoFlowLogo({ collapsed = false }: { collapsed?: boolean }) {
  return (
    <span className="flex items-center gap-2 select-none">
      <DasolabsMark className="h-5 w-4 text-[var(--brand)]" />
      {!collapsed && (
        <span className="font-semibold tracking-tight text-[15px]">
          Daso<span className="text-[var(--brand)]">Flow</span>
        </span>
      )}
    </span>
  );
}
