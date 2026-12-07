import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";

/**
 * Notifications : enregistrées en base (cloche dans l'application) et, si un serveur SMTP est configuré,
 * envoyées par e-mail aux personnes qui ne l'ont pas désactivé dans « Mon compte ».
 *   SMTP_HOST, SMTP_PORT (587), SMTP_USER, SMTP_PASS, SMTP_FROM (« DasoFlow <noreply@…> »), SMTP_SECURE (true pour 465)
 */
export type NotificationType = "mention" | "comment" | "assigned";
export interface NotificationInput {
  type: NotificationType;
  title: string;
  body?: string;
  /** Lien relatif dans l'application (ex. /projects/…/gantt?task=…). */
  link?: string;
}

export const EMAIL_PREF = "notify.email";
export const smtpConfigured = () => !!process.env.SMTP_HOST;

export async function notify(userIds: string[], n: NotificationInput, opts: { exclude?: string } = {}) {
  const ids = [...new Set(userIds)].filter((u) => u && u !== opts.exclude);
  if (!ids.length) return;
  const active = await db.select({ id: schema.users.id, email: schema.users.email, name: schema.users.name }).from(schema.users).where(and(inArray(schema.users.id, ids), eq(schema.users.active, true)));
  if (!active.length) return;
  await db.insert(schema.notifications).values(active.map((u) => ({ userId: u.id, type: n.type, title: n.title.slice(0, 300), body: (n.body ?? "").slice(0, 2000), link: n.link ?? null })));
  if (smtpConfigured()) void sendEmails(active, n).catch((e) => console.error("[notifications] e-mail", e));
}

async function sendEmails(users: { id: string; email: string; name: string }[], n: NotificationInput) {
  const prefs = await db
    .select({ userId: schema.userPreferences.userId, value: schema.userPreferences.value })
    .from(schema.userPreferences)
    .where(and(inArray(schema.userPreferences.userId, users.map((u) => u.id)), eq(schema.userPreferences.key, EMAIL_PREF)));
  const off = new Set(prefs.filter((p) => p.value === false).map((p) => p.userId));
  const to = users.filter((u) => !off.has(u.id));
  if (!to.length) return;
  const { createTransport } = await import("nodemailer");
  const port = Number(process.env.SMTP_PORT ?? 587);
  const transport = createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: process.env.SMTP_SECURE ? process.env.SMTP_SECURE === "true" : port === 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
  });
  const base = (process.env.APP_URL ?? "").replace(/\/$/, "");
  const url = n.link ? `${base}${n.link}` : base;
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  for (const u of to) {
    await transport.sendMail({
      from: process.env.SMTP_FROM ?? `DasoFlow <${process.env.SMTP_USER ?? "noreply@localhost"}>`,
      to: u.email,
      subject: n.title,
      text: `${n.title}\n\n${n.body ?? ""}\n\n${url}\n\n— DasoFlow (désactivez ces e-mails dans « Mon compte »)`,
      html: `<div style="font-family:Arial,sans-serif;font-size:14px;color:#202037">
<p style="font-size:15px;font-weight:bold">${esc(n.title)}</p>
${n.body ? `<p style="white-space:pre-wrap;border-left:3px solid #3434E8;padding-left:10px;color:#444">${esc(n.body)}</p>` : ""}
<p><a href="${esc(url)}" style="background:#3434E8;color:#fff;padding:8px 14px;border-radius:6px;text-decoration:none">Ouvrir dans DasoFlow</a></p>
<p style="color:#888;font-size:12px">Vous recevez cet e-mail car vous êtes concerné par cette tâche. Désactivez ces e-mails dans « Mon compte ».</p></div>`,
    });
  }
}

/** Comptes liés aux ressources affectées à une tâche. */
export async function usersOfTask(taskId: string): Promise<string[]> {
  const rows = await db
    .select({ userId: schema.resources.userId })
    .from(schema.resourceAssignments)
    .innerJoin(schema.resources, eq(schema.resources.id, schema.resourceAssignments.resourceId))
    .where(eq(schema.resourceAssignments.taskId, taskId));
  return rows.map((r) => r.userId).filter((x): x is string => !!x);
}
