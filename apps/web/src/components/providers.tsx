"use client";

import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { Toaster } from "sonner";
import { translate, type Locale, type MessageKey } from "@/lib/i18n";

interface UIContext {
  locale: Locale;
  setLocale: (l: Locale) => void;
  theme: "light" | "dark";
  toggleTheme: () => void;
  /** Mode simple (par défaut) : interface épurée ; mode expert : tous les paramètres MS Project. */
  expert: boolean;
  toggleExpert: () => void;
  /** Taille d'affichage de l'interface (texte, menus, boutons). */
  size: "standard" | "large";
  setSize: (s: "standard" | "large") => void;
  t: (k: MessageKey) => string;
}

const Ctx = createContext<UIContext | null>(null);

function setCookie(name: string, value: string) {
  document.cookie = `${name}=${value}; path=/; max-age=31536000; samesite=lax`;
}

export function Providers({
  children,
  locale: initialLocale,
  theme: initialTheme,
  expert: initialExpert = false,
  size: initialSize = "standard",
}: {
  children: React.ReactNode;
  locale: Locale;
  theme: "light" | "dark";
  expert?: boolean;
  size?: "standard" | "large";
}) {
  const [size, setSizeState] = useState(initialSize);
  const setSize = useCallback((s: "standard" | "large") => {
    setSizeState(s);
    document.documentElement.dataset.size = s;
    setCookie("df_size", s);
  }, []);
  const [expert, setExpert] = useState(initialExpert);
  const toggleExpert = useCallback(() => {
    setExpert((cur) => {
      setCookie("df_mode", cur ? "simple" : "expert");
      return !cur;
    });
  }, []);
  const [locale, setLocaleState] = useState<Locale>(initialLocale);
  const [theme, setTheme] = useState(initialTheme);
  const setLocale = useCallback((l: Locale) => {
    setLocaleState(l);
    setCookie("df_locale", l);
    document.documentElement.lang = l;
  }, []);
  const toggleTheme = useCallback(() => {
    setTheme((cur) => {
      const next = cur === "dark" ? "light" : "dark";
      document.documentElement.classList.toggle("dark", next === "dark");
      setCookie("df_theme", next);
      return next;
    });
  }, []);
  const value = useMemo(
    () => ({ locale, setLocale, theme, toggleTheme, expert, toggleExpert, size, setSize, t: (k: MessageKey) => translate(locale, k) }),
    [locale, setLocale, theme, toggleTheme, expert, toggleExpert, size, setSize],
  );
  return (
    <Ctx.Provider value={value}>
      {children}
      <Toaster theme={theme} position="bottom-right" toastOptions={{ style: { fontSize: size === "large" ? 15 : 13.5 } }} />
    </Ctx.Provider>
  );
}

export function useUI() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useUI hors Providers");
  return c;
}
