"use client";

import {
  Briefcase,
  CheckSquare,
  ChevronsLeft,
  ChevronsRight,
  FolderKanban,
  Home,
  Languages,
  LayoutTemplate,
  LogOut,
  Moon,
  Search,
  Shield,
  SlidersHorizontal,
  Sun,
  Users,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { DasoFlowLogo } from "@/components/brand";
import { useUI } from "@/components/providers";
import type { MessageKey } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { logoutAction } from "@/app/login/actions";
import { NotificationBell } from "./notification-bell";
import { AccountDialog } from "./account-dialog";
import { CommandPalette } from "./command-palette";

export interface ShellUser {
  id: string;
  name: string;
  email: string;
  role: string;
}

const NAV: { href: string; key: MessageKey; icon: typeof Home; admin?: boolean; expert?: boolean }[] = [
  { href: "/", key: "nav.home", icon: Home },
  { href: "/projects", key: "nav.projects", icon: FolderKanban },
  { href: "/portfolio", key: "nav.portfolio", icon: Briefcase, expert: true },
  { href: "/my-tasks", key: "nav.myTasks", icon: CheckSquare },
  { href: "/resources", key: "nav.resources", icon: Users, expert: true },
  { href: "/templates", key: "nav.templates", icon: LayoutTemplate, expert: true },
  { href: "/admin", key: "nav.admin", icon: Shield, admin: true },
];

export function AppShell({ user, children }: { user: ShellUser; children: React.ReactNode }) {
  const pathname = usePathname();
  const { t, theme, toggleTheme, locale, setLocale, expert, toggleExpert } = useUI();
  const [collapsed, setCollapsed] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);

  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem("df_nav_collapsed") === "1");
    } catch {
      /* stockage indisponible */
    }
  }, []);
  const toggle = () =>
    setCollapsed((c) => {
      try {
        localStorage.setItem("df_nav_collapsed", c ? "0" : "1");
      } catch {
        /* ignore */
      }
      return !c;
    });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
      if ((e.metaKey || e.ctrlKey) && e.key === "\\") {
        e.preventDefault();
        toggle();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const isActive = (href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));

  return (
    <div className="h-screen flex overflow-hidden">
      <aside
        className={cn(
          "no-print shrink-0 flex flex-col border-r border-line bg-surface transition-[width] duration-150 data-[fs=true]:hidden",
          collapsed ? "w-[52px]" : "w-[212px]",
        )}
        id="df-sidebar"
      >
        <div className={cn("h-11 flex items-center border-b border-line", collapsed ? "justify-center" : "px-3.5")}>
          <Link href="/" aria-label="DasoFlow">
            <DasoFlowLogo collapsed={collapsed} />
          </Link>
          {!collapsed && (
            <span className="ml-auto">
              <NotificationBell collapsed={false} />
            </span>
          )}
        </div>
        {collapsed && (
          <div className="flex justify-center pt-2">
            <NotificationBell collapsed />
          </div>
        )}
        <div className="p-2">
          <button
            onClick={() => setPaletteOpen(true)}
            className={cn("btn-ghost w-full justify-start text-muted border border-line h-7", collapsed && "justify-center px-0")}
            title={`${t("nav.search")} (Ctrl+K)`}
          >
            <Search className="size-3.5" />
            {!collapsed && (
              <>
                <span className="flex-1 text-left">{t("nav.search")}</span>
                <span className="kbd">⌘K</span>
              </>
            )}
          </button>
        </div>
        <nav className="flex-1 px-2 space-y-0.5 overflow-y-auto scroll-thin">
          {NAV.filter((n) => (!n.admin || user.role === "ADMIN") && (!n.expert || expert)).map((n) => (
            <Link
              key={n.href}
              href={n.href}
              title={collapsed ? t(n.key) : undefined}
              className={cn(
                "flex items-center gap-2.5 h-7 rounded-[var(--radius)] text-[12.5px] font-medium transition-colors",
                collapsed ? "justify-center" : "px-2",
                isActive(n.href) ? "bg-brand-soft text-brand" : "text-fg-2 hover:bg-surface-2 hover:text-fg",
              )}
            >
              <n.icon className="size-4 shrink-0" strokeWidth={1.75} />
              {!collapsed && t(n.key)}
            </Link>
          ))}
        </nav>
        <div className="px-2 pb-2">
          <button
            onClick={toggleExpert}
            className={cn("w-full flex items-center gap-2 h-7 rounded-[var(--radius)] border border-line text-[12px] hover:bg-surface-2", collapsed ? "justify-center" : "px-2")}
            title={expert ? "Mode expert : tous les paramètres. Cliquer pour revenir au mode simple." : "Mode simple : l'essentiel. Cliquer pour afficher tous les paramètres (mode expert)."}
          >
            <SlidersHorizontal className={cn("size-3.5 shrink-0", expert && "text-brand")} />
            {!collapsed && (
              <>
                <span className="flex-1 text-left">{expert ? "Mode expert" : "Mode simple"}</span>
                <span className={cn("w-6 h-3.5 rounded-full relative transition-colors", expert ? "bg-brand" : "bg-surface-3")}>
                  <span className={cn("absolute top-0.5 size-2.5 rounded-full bg-white transition-all", expert ? "left-3" : "left-0.5")} />
                </span>
              </>
            )}
          </button>
        </div>
        <div className={cn("border-t border-line p-2 flex gap-1", collapsed ? "flex-col items-center" : "items-center")}>
          <button className="btn-icon" onClick={toggleTheme} title={theme === "dark" ? t("theme.light") : t("theme.dark")}>
            {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
          </button>
          <button className="btn-icon" onClick={() => setLocale(locale === "fr" ? "en" : "fr")} title="Langue / Language">
            <Languages className="size-4" />
          </button>
          <form action={logoutAction}>
            <button className="btn-icon" title={t("auth.logout")}>
              <LogOut className="size-4" />
            </button>
          </form>
          <button className="btn-icon ml-auto" onClick={toggle} title={`${t("nav.collapse")} (Ctrl+\\)`}>
            {collapsed ? <ChevronsRight className="size-4" /> : <ChevronsLeft className="size-4" />}
          </button>
        </div>
        {!collapsed && (
          <button className="mx-2 mb-2 -mt-1 px-1.5 py-1 rounded text-left text-[11px] text-muted hover:bg-surface-2 hover:text-fg truncate" title={`${user.email} : mon compte et mot de passe`} onClick={() => setAccountOpen(true)}>
            {user.name}
            <span className="block text-[10.5px] opacity-80">{user.role === "ADMIN" ? "Administrateur" : user.role === "PM" ? "Utilisateur" : user.role} · Mon compte</span>
          </button>
        )}
        <AccountDialog open={accountOpen} onOpenChange={setAccountOpen} user={user} />
      </aside>
      <main className="flex-1 min-w-0 flex flex-col overflow-hidden">{children}</main>
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
    </div>
  );
}
