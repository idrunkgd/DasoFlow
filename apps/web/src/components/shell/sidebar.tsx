"use client";

import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import * as Tooltip from "@radix-ui/react-tooltip";
import {
  ALargeSmall,
  Briefcase,
  Check,
  CheckSquare,
  ChevronLeft,
  ChevronsUpDown,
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
  UserRound,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useLayoutEffect, useRef, useState } from "react";
import { DasolabsMark } from "@/components/brand";
import { useUI } from "@/components/providers";
import type { MessageKey } from "@/lib/i18n";
import { cn, initialsOf } from "@/lib/utils";
import { logoutAction } from "@/app/login/actions";
import { NotificationBell } from "./notification-bell";

export interface SidebarUser {
  id: string;
  name: string;
  email: string;
  role: string;
}

type NavItem = { href: string; key: MessageKey; icon: typeof Home; admin?: boolean; expert?: boolean };
/** Navigation principale, regroupée en sections. */
const NAV: { section: string; items: NavItem[] }[] = [
  {
    section: "Mon travail",
    items: [
      { href: "/", key: "nav.home", icon: Home },
      { href: "/my-tasks", key: "nav.myTasks", icon: CheckSquare },
    ],
  },
  {
    section: "Projets",
    items: [
      { href: "/projects", key: "nav.projects", icon: FolderKanban },
      { href: "/portfolio", key: "nav.portfolio", icon: Briefcase, expert: true },
      { href: "/templates", key: "nav.templates", icon: LayoutTemplate, expert: true },
    ],
  },
  {
    section: "Équipe",
    items: [
      { href: "/resources", key: "nav.resources", icon: Users, expert: true },
      { href: "/admin", key: "nav.admin", icon: Shield, admin: true },
    ],
  },
];

/** Infobulle à droite, affichée seulement quand la barre est repliée. */
function Tip({ show, label, children }: { show: boolean; label: string; children: React.ReactNode }) {
  if (!show) return <>{children}</>;
  return (
    <Tooltip.Root delayDuration={80}>
      <Tooltip.Trigger asChild>{children}</Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content side="right" sideOffset={14} className="df-side-tip z-[70]">
          {label}
          <Tooltip.Arrow className="fill-[#1f1f3a]" width={10} height={5} />
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}

/**
 * Barre latérale : fond sombre de la marque, sections, surlignage de l'entrée active qui glisse d'une page à l'autre,
 * repli animé (Ctrl+\) avec infobulles, menu du compte (thème, taille d'affichage, langue, déconnexion).
 */
export function Sidebar({
  user,
  pathname,
  collapsed,
  onToggle,
  onSearch,
  onAccount,
}: {
  user: SidebarUser;
  pathname: string;
  collapsed: boolean;
  onToggle: () => void;
  onSearch: () => void;
  onAccount: () => void;
}) {
  const { t, theme, toggleTheme, locale, setLocale, expert, toggleExpert, size, setSize } = useUI();
  const navRef = useRef<HTMLElement>(null);
  const [pill, setPill] = useState<{ top: number; height: number } | null>(null);

  const isActive = (href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));
  const groups = NAV.map((g) => ({ ...g, items: g.items.filter((n) => (!n.admin || user.role === "ADMIN") && (!n.expert || expert)) })).filter((g) => g.items.length);

  // Surlignage animé : il se place sous l'entrée active et glisse quand on change de page.
  useLayoutEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const place = () => {
      const el = nav.querySelector<HTMLElement>('[aria-current="page"]');
      setPill(el ? { top: el.offsetTop, height: el.offsetHeight } : null);
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(nav);
    return () => ro.disconnect();
  }, [pathname, collapsed, expert, size]);

  const roleLabel = user.role === "ADMIN" ? "Administrateur" : user.role === "PM" ? "Utilisateur" : user.role === "VIEWER" ? "Lecteur" : user.role;

  return (
    <Tooltip.Provider>
      <aside id="df-sidebar" data-collapsed={collapsed} aria-label="Navigation principale" className="df-side no-print data-[fs=true]:hidden">
        {/* En-tête : logo et notifications */}
        <div className="df-side-head">
          <Link href="/" aria-label="DasoFlow" className="df-side-logo">
            <span className="df-side-mark">
              <DasolabsMark className="h-[18px] w-[15px] text-white" />
            </span>
            <span className="df-side-label df-side-brand">
              Daso<span>Flow</span>
            </span>
          </Link>
          <span className="df-side-label ml-auto">
            <NotificationBell collapsed={false} />
          </span>
        </div>

        {/* Recherche */}
        <div className="px-3 pt-4 pb-1">
          <Tip show={collapsed} label={`${t("nav.search")} (Ctrl+K)`}>
            <button onClick={onSearch} className="df-side-search" aria-label={t("nav.search")}>
              <Search strokeWidth={2} />
              <span className="df-side-label flex-1 text-left">{t("nav.search")}</span>
              <span className="df-side-label df-side-kbd">Ctrl K</span>
            </button>
          </Tip>
          {collapsed && (
            <div className="mt-2 flex justify-center">
              <NotificationBell collapsed />
            </div>
          )}
        </div>

        {/* Navigation */}
        <nav ref={navRef} className="relative flex-1 overflow-y-auto overflow-x-hidden px-3 pb-3 df-side-scroll">
          <span aria-hidden className="df-side-pill" style={pill ? { transform: `translateY(${pill.top}px)`, height: pill.height, opacity: 1 } : { opacity: 0 }} />
          {groups.map((g) => (
            <div key={g.section} className="mt-5 first:mt-3">
              <div className="df-side-section">
                <span className="df-side-label">{g.section}</span>
              </div>
              <ul className="space-y-1">
                {g.items.map((n) => (
                  <li key={n.href}>
                    <Tip show={collapsed} label={t(n.key)}>
                      <Link href={n.href} aria-current={isActive(n.href) ? "page" : undefined} className="df-side-item">
                        <n.icon strokeWidth={1.9} />
                        <span className="df-side-label">{t(n.key)}</span>
                      </Link>
                    </Tip>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>

        {/* Pied : mode, compte */}
        <div className="df-side-foot">
          <Tip show={collapsed} label={expert ? "Mode expert (activé)" : "Mode expert (désactivé)"}>
            <button
              onClick={toggleExpert}
              className="df-side-item w-full"
              aria-pressed={expert}
              title={collapsed ? undefined : expert ? "Tous les paramètres sont affichés. Cliquer pour revenir au mode simple." : "L'essentiel seulement. Cliquer pour afficher tous les paramètres."}
            >
              <SlidersHorizontal strokeWidth={1.9} className={cn(expert && "text-[#a5a5ff]")} />
              <span className="df-side-label flex-1 text-left">Mode expert</span>
              <span className={cn("df-side-label df-switch", expert && "on")} aria-hidden>
                <span />
              </span>
            </button>
          </Tip>

          <DropdownMenu.Root>
            <DropdownMenu.Trigger asChild>
              <button className="df-side-user" aria-label={`Compte de ${user.name}`}>
                <span className="df-side-avatar">{initialsOf(user.name)}</span>
                <span className="df-side-label min-w-0 flex-1 text-left">
                  <span className="block truncate font-semibold text-white text-[14px] leading-tight">{user.name}</span>
                  <span className="block truncate text-[12px] text-white/55 leading-tight mt-0.5">{roleLabel}</span>
                </span>
                <ChevronsUpDown className="df-side-label size-4 text-white/50 shrink-0" />
              </button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content side={collapsed ? "right" : "top"} align={collapsed ? "end" : "start"} sideOffset={10} className="df-menu z-[70] w-[260px]">
                <div className="px-3 pt-2.5 pb-2 border-b border-line mb-1">
                  <div className="font-semibold truncate">{user.name}</div>
                  <div className="text-[12.5px] text-muted truncate">{user.email}</div>
                </div>
                <DropdownMenu.Item className="df-menu-item" onSelect={onAccount}>
                  <UserRound /> Mon compte et mot de passe
                </DropdownMenu.Item>
                <DropdownMenu.Item className="df-menu-item" onSelect={(e) => (e.preventDefault(), toggleTheme())}>
                  {theme === "dark" ? <Sun /> : <Moon />} {theme === "dark" ? "Thème clair" : "Thème sombre"}
                </DropdownMenu.Item>
                <DropdownMenu.Label className="px-3 pt-2 pb-1 text-[11.5px] font-semibold uppercase tracking-wide text-muted">Taille d&apos;affichage</DropdownMenu.Label>
                {(["standard", "large"] as const).map((s) => (
                  <DropdownMenu.Item key={s} className="df-menu-item" onSelect={(e) => (e.preventDefault(), setSize(s))}>
                    <ALargeSmall className={s === "large" ? "" : "opacity-60"} /> {s === "large" ? "Grand" : "Standard"}
                    {size === s && <Check className="ml-auto text-brand" />}
                  </DropdownMenu.Item>
                ))}
                <DropdownMenu.Separator className="my-1 h-px bg-line" />
                <DropdownMenu.Item className="df-menu-item" onSelect={(e) => (e.preventDefault(), setLocale(locale === "fr" ? "en" : "fr"))}>
                  <Languages /> {locale === "fr" ? "English" : "Français"}
                </DropdownMenu.Item>
                <DropdownMenu.Separator className="my-1 h-px bg-line" />
                <form action={logoutAction}>
                  <DropdownMenu.Item asChild className="df-menu-item text-danger">
                    <button type="submit" className="w-full">
                      <LogOut /> {t("auth.logout")}
                    </button>
                  </DropdownMenu.Item>
                </form>
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        </div>

        {/* Poignée de repli, au bord de la barre */}
        <button className="df-side-handle" onClick={onToggle} aria-label={collapsed ? "Déployer la navigation" : t("nav.collapse")} title={`${collapsed ? "Déployer" : "Réduire"} la navigation (Ctrl+\\)`}>
          <ChevronLeft strokeWidth={2.2} />
        </button>
      </aside>
    </Tooltip.Provider>
  );
}
