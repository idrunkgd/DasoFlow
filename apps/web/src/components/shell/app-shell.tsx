"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { AccountDialog } from "./account-dialog";
import { CommandPalette } from "./command-palette";
import { Sidebar } from "./sidebar";

export interface ShellUser {
  id: string;
  name: string;
  email: string;
  role: string;
}

export function AppShell({ user, children }: { user: ShellUser; children: React.ReactNode }) {
  const pathname = usePathname();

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


  return (
    <div className="h-screen flex overflow-hidden">
      <Sidebar user={user} pathname={pathname} collapsed={collapsed} onToggle={toggle} onSearch={() => setPaletteOpen(true)} onAccount={() => setAccountOpen(true)} />
      <AccountDialog open={accountOpen} onOpenChange={setAccountOpen} user={user} />
      <main className="flex-1 min-w-0 flex flex-col overflow-hidden">{children}</main>
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
    </div>
  );
}
