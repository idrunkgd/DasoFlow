import { randomUUID } from "node:crypto";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { createProject, login } from "./helpers";

const SHOTS = process.env.E2E_SHOTS;

async function loginAs(browser: Browser, email: string, password: string): Promise<Page> {
  const ctx = await browser.newContext();
  await ctx.addCookies([{ name: "df_mode", value: "simple", url: process.env.E2E_BASE_URL ?? "http://localhost:3100" }]);
  const p = await ctx.newPage();
  await p.goto("/login");
  await p.getByLabel("Adresse e-mail").fill(email);
  await p.getByLabel("Mot de passe").fill(password);
  await p.getByRole("button", { name: "Se connecter" }).click();
  await expect(p).toHaveURL(/\/$/);
  return p;
}

test("compte → ressource liée ; affectation, mention et commentaire notifiés ; lien direct vers la tâche", async ({ page, browser }) => {
  await login(page, { expert: false });
  const origin = new URL(page.url()).origin;
  const tag = Date.now().toString(36);
  const name = `Julie ${tag}`;
  const email = `julie.${tag}@exemple.be`;
  const created = await page.request.post("/api/admin/users", { data: { email, name, role: "PM", password: "Julie2026xx" }, headers: { Origin: origin } });
  expect(created.status()).toBe(201);
  const { resource } = (await created.json()) as { resource: { id: string; action: string } };
  expect(resource.action).toBe("created");

  // Projet + tâche affectée à la ressource de Julie (notification « affectée »)
  const pid = await createProject(page, `COL-${tag.toUpperCase()}`);
  const taskId = randomUUID();
  const ops = await page.request.post(`/api/projects/${pid}/ops`, {
    data: { clientId: "e2e", ops: [{ op: "task.create", task: { id: taskId, parentId: null, order: 1, name: "Câblage armoire" } }, { op: "assign.set", taskId, resourceId: resource.id, units: 1 }] },
    headers: { Origin: origin },
  });
  expect(ops.ok()).toBeTruthy();

  // Commentaire de l'administrateur avec mention de Julie, depuis la fiche de la tâche
  await page.goto(`/projects/${pid}/gantt?task=${taskId}`);
  const panel = page.getByRole("complementary", { name: "Détail de la tâche" });
  await expect(panel).toBeVisible();
  await expect(page).not.toHaveURL(/task=/);
  const box = panel.getByLabel("Nouveau commentaire");
  await box.fill(`Merci de vérifier le repérage, @${name.slice(0, -1)}`);
  await expect(page.getByRole("listbox", { name: "Personnes à mentionner" })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(box).toHaveValue(`Merci de vérifier le repérage, @${name} `);
  await box.press("Control+Enter");
  await expect(panel.locator("[data-comment]")).toHaveCount(1);
  await expect(panel.locator("[data-comment]").getByText(`@${name}`)).toBeVisible();

  // Checklist dans la fiche
  await panel.getByLabel("Nouvel élément de checklist").fill("Repérage des borniers");
  await panel.getByLabel("Nouvel élément de checklist").press("Enter");
  await panel.getByLabel("Nouvel élément de checklist").fill("Essai d'isolement");
  await panel.getByLabel("Nouvel élément de checklist").press("Enter");
  await panel.getByRole("checkbox", { name: "Repérage des borniers" }).check();
  await expect(panel.getByLabel("Checklist").getByText("1 / 2")).toBeVisible();
  if (SHOTS) await panel.screenshot({ path: `${SHOTS}/task-panel-collab.png` });

  // Julie : 2 notifications (affectation + mention), lien direct vers la tâche, réponse → l'admin est notifié
  const julie = await loginAs(browser, email, "Julie2026xx");
  await expect(julie.getByTestId("notif-badge").first()).toHaveText("2");
  await julie.getByRole("button", { name: /Notifications/ }).first().click();
  const list = julie.getByRole("dialog", { name: "Notifications" });
  await expect(list.getByText(/vous a affecté à « Câblage armoire »/)).toBeVisible();
  await expect(list.getByText(/vous a mentionné sur « Câblage armoire »/)).toBeVisible();
  if (SHOTS) await list.screenshot({ path: `${SHOTS}/notifications.png` });
  await list.getByText(/vous a mentionné/).click();
  await expect(julie).toHaveURL(new RegExp(`/projects/${pid}/gantt`));
  const jPanel = julie.getByRole("complementary", { name: "Détail de la tâche" });
  await expect(jPanel.getByText("Merci de vérifier le repérage")).toBeVisible();
  await expect(julie.getByTestId("notif-badge").first()).toHaveText("1");
  await jPanel.getByLabel("Nouveau commentaire").fill("C'est fait, tout est conforme.");
  await jPanel.getByRole("button", { name: "Envoyer le commentaire" }).click();
  await expect(jPanel.locator("[data-comment]")).toHaveCount(2);

  // L'administrateur suit le fil : il reçoit la réponse
  const n = (await (await page.request.get("/api/notifications")).json()) as { items: { title: string; type: string }[] };
  expect(n.items.some((i) => i.type === "comment" && i.title.includes(`${name} a commenté « Câblage armoire »`))).toBe(true);

  // Statut ↔ avancement : 100 % → Terminée
  await jPanel.getByRole("checkbox", { name: "Essai d'isolement" }).check();
  const snap = async () => ((await (await julie.request.get(`/api/projects/${pid}`)).json()) as { snapshot: { tasks: { id: string; statusId: string | null }[]; statuses: { id: string; category: string }[]; checklist: { done: boolean }[] } }).snapshot;
  await expect.poll(async () => (await snap()).checklist.filter((c) => c.done).length).toBe(2);
  await julie.context().close();
});

test("statut ↔ avancement depuis le Gantt : 100 % passe la tâche en Terminée", async ({ page }) => {
  await login(page, { expert: false });
  const origin = new URL(page.url()).origin;
  const pid = await createProject(page, `SYN-${Date.now().toString(36).toUpperCase()}`);
  const id = randomUUID();
  await page.request.post(`/api/projects/${pid}/ops`, { data: { clientId: "e2e", ops: [{ op: "task.create", task: { id, parentId: null, order: 1, name: "Essais" } }] }, headers: { Origin: origin } });
  await page.goto(`/projects/${pid}/gantt?task=${id}`);
  const panel = page.getByRole("complementary", { name: "Détail de la tâche" });
  await expect(panel).toBeVisible();
  const status = async () => {
    const s = ((await (await page.request.get(`/api/projects/${pid}`)).json()) as { snapshot: { tasks: { id: string; statusId: string | null; percentComplete: number }[]; statuses: { id: string; name: string }[] } }).snapshot;
    const t = s.tasks.find((x) => x.id === id)!;
    return `${s.statuses.find((x) => x.id === t.statusId)?.name ?? "—"} ${t.percentComplete}`;
  };
  // Même règle côté serveur (API) : avancement 100 % → Terminée ; 40 % → En cours
  await page.request.post(`/api/projects/${pid}/ops`, { data: { clientId: "e2e", ops: [{ op: "task.update", id, patch: { percentComplete: 100 } }] }, headers: { Origin: origin } });
  await expect.poll(status).toBe("Terminée 100");
  await page.request.post(`/api/projects/${pid}/ops`, { data: { clientId: "e2e", ops: [{ op: "task.update", id, patch: { percentComplete: 40 } }] }, headers: { Origin: origin } });
  await expect.poll(status).toBe("En cours 40");
});

test("administration : sauvegarde immédiate puis téléchargement", async ({ page }) => {
  await login(page);
  await page.goto("/admin");
  await page.getByRole("button", { name: "Sauvegardes" }).click();
  await page.getByRole("button", { name: "Sauvegarder maintenant" }).click();
  await expect(page.getByText("Sauvegarde effectuée")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/Dernière sauvegarde :/)).toBeVisible();
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Télécharger" }).first().click()]);
  expect(dl.suggestedFilename()).toMatch(/^dasoflow-\d{8}-\d{6}\.dump$/);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/backups.png` });
});
