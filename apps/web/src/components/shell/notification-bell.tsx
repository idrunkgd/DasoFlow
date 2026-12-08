"use client";

import { AtSign, Bell, CheckCheck, MessageSquare, UserPlus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";

interface Item {
  id: string;
  type: "mention" | "comment" | "assigned" | string;
  title: string;
  body: string;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}
interface Data {
  unread: number;
  items: Item[];
  email: { available: boolean; enabled: boolean };
}

const ICON: Record<string, typeof Bell> = { mention: AtSign, comment: MessageSquare, assigned: UserPlus };

function ago(iso: string) {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (s < 60) return "à l'instant";
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  if (s < 86400) return `${Math.floor(s / 3600)} h`;
  return `${Math.floor(s / 86400)} j`;
}

/** Cloche de notifications : mentions, commentaires sur mes tâches, nouvelles affectations. */
export function NotificationBell({ collapsed }: { collapsed: boolean }) {
  const router = useRouter();
  const [data, setData] = useState<Data | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);

  const load = useCallback(async () => {
    const r = await fetch("/api/notifications").catch(() => null);
    if (r?.ok) setData((await r.json()) as Data);
  }, []);
  useEffect(() => {
    void load();
    const t = setInterval(() => document.visibilityState === "visible" && void load(), 45_000);
    const onFocus = () => void load();
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(t);
      window.removeEventListener("focus", onFocus);
    };
  }, [load]);
  useEffect(() => {
    if (!pos) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setPos(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pos]);

  const markRead = async (ids?: string[]) => {
    await fetch("/api/notifications", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "read", ids }) });
    void load();
  };
  const open = (n: Item) => {
    setPos(null);
    if (!n.readAt) void markRead([n.id]);
    if (n.link) router.push(n.link);
  };
  const unread = data?.unread ?? 0;

  return (
    <>
      <button
        ref={btn}
        className={cn("btn-icon relative", pos && "bg-surface-2")}
        aria-label={unread ? `Notifications (${unread} non lue${unread > 1 ? "s" : ""})` : "Notifications"}
        title="Notifications"
        onClick={() => {
          if (pos) return setPos(null);
          const r = btn.current!.getBoundingClientRect();
          setPos({ left: collapsed ? r.right + 8 : r.left, top: r.bottom + 6 });
          void load();
        }}
      >
        <Bell className="size-[19px]" />
        {unread > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[15px] h-[15px] px-1 rounded-full bg-[var(--danger)] text-white text-[9.5px] font-semibold grid place-items-center tabular" data-testid="notif-badge">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>
      {pos &&
        createPortal(
          <>
            <div className="fixed inset-0 z-[60]" onClick={() => setPos(null)} />
            <div role="dialog" aria-label="Notifications" className="fixed z-[61] panel shadow-[var(--shadow-pop)] w-[360px] max-w-[92vw] text-[12.5px] animate-in flex flex-col" style={{ left: pos.left, top: pos.top, maxHeight: `calc(100vh - ${pos.top + 12}px)` }}>
              <div className="flex items-center gap-2 px-3 h-10 border-b border-line shrink-0">
                <span className="font-semibold">Notifications</span>
                {unread > 0 && <span className="chip bg-brand-soft text-brand">{unread} non lue{unread > 1 ? "s" : ""}</span>}
                {unread > 0 && (
                  <button className="btn-ghost h-6 ml-auto text-[11.5px]" onClick={() => void markRead()}>
                    <CheckCheck className="size-3.5" /> Tout marquer comme lu
                  </button>
                )}
              </div>
              <div className="overflow-y-auto scroll-thin">
                {!data?.items.length && <p className="px-3 py-6 text-center text-muted">Aucune notification. Vous serez prévenu ici quand on vous mentionne, commente vos tâches ou vous en affecte une.</p>}
                {data?.items.map((n) => {
                  const Icon = ICON[n.type] ?? Bell;
                  return (
                    <button key={n.id} className={cn("w-full text-left flex gap-2.5 px-3 py-2 border-b border-line/60 hover:bg-surface-2", !n.readAt && "bg-brand-soft/40")} onClick={() => open(n)}>
                      <Icon className={cn("size-4 mt-0.5 shrink-0", n.readAt ? "text-muted" : "text-brand")} />
                      <span className="min-w-0 flex-1">
                        <span className={cn("block leading-snug", !n.readAt && "font-medium")}>{n.title}</span>
                        {n.body && <span className="block text-muted leading-snug line-clamp-2 mt-0.5">{n.body}</span>}
                      </span>
                      <span className="text-[11px] text-muted shrink-0 tabular">{ago(n.createdAt)}</span>
                    </button>
                  );
                })}
              </div>
              {data && (
                <label className="flex items-center gap-2 px-3 py-2 border-t border-line text-[12px] text-fg-2 shrink-0">
                  <input
                    type="checkbox"
                    className="accent-[var(--brand)]"
                    checked={data.email.enabled}
                    disabled={!data.email.available}
                    onChange={async (e) => {
                      await fetch("/api/notifications", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "email", enabled: e.target.checked }) });
                      void load();
                    }}
                  />
                  {data.email.available ? "Recevoir aussi ces notifications par e-mail" : "E-mails non configurés sur le serveur (SMTP)"}
                </label>
              )}
            </div>
          </>,
          document.body,
        )}
    </>
  );
}
