import { expect, test } from "@playwright/test";
import { createProject, login } from "./helpers";

test("groupes Utilisateur / Administrateur : création du compte, droits, changement de mot de passe", async ({ page, browser }) => {
  await login(page, { expert: false });
  const stamp = Date.now().toString(36);
  const colleague = { email: `collegue-${stamp}@dasolabs.test`, name: `Collègue ${stamp}`, password: "Bienvenue2027x" };
  // Projet dont le collègue n'est ni chef ni membre.
  const pid = await createProject(page, `GRP-${stamp.toUpperCase()}`);

  // L'administrateur crée le compte dans le groupe « Utilisateur » (proposé par défaut)
  await page.goto("/admin");
  await expect(page.getByText("Voit tous les projets et y travaille")).toBeVisible();
  const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Créer" }) });
  await form.getByLabel("E-mail").fill(colleague.email);
  await form.getByLabel("Nom").fill(colleague.name);
  await expect(form.getByLabel("Groupe")).toHaveValue("PM");
  await expect(form.getByLabel("Groupe").locator("option")).toHaveText(["Utilisateur", "Administrateur"]);
  await form.getByLabel("Mot de passe initial").fill(colleague.password);
  await form.getByRole("button", { name: "Créer" }).click();
  await expect(page.getByRole("cell", { name: colleague.email })).toBeVisible();
  await page.screenshot({ path: "e2e/screens/admin-groups.png" });

  // Le collègue se connecte
  const ctx = await browser.newContext();
  const cp = await ctx.newPage();
  await ctx.addCookies([{ name: "df_mode", value: "simple", url: process.env.E2E_BASE_URL ?? "http://localhost:3100" }]);
  await cp.goto("/login");
  await cp.getByLabel("Adresse e-mail").fill(colleague.email);
  await cp.getByLabel("Mot de passe").fill(colleague.password);
  await cp.getByRole("button", { name: "Se connecter" }).click();
  await expect(cp).toHaveURL(/\/$/);
  const origin = new URL(cp.url()).origin;

  // Voit et modifie tous les projets, sans en être membre
  expect((await cp.request.get(`/api/projects/${pid}`)).status()).toBe(200);
  const write = await cp.request.post(`/api/projects/${pid}/ops`, {
    data: { clientId: "t", ops: [{ op: "task.create", task: { id: crypto.randomUUID(), parentId: null, order: 1, name: "Tâche du collègue" } }] },
    headers: { Origin: origin },
  });
  expect(write.status()).toBe(200);
  const list = (await (await cp.request.get("/api/projects")).json()) as { projects: { id: string }[] };
  expect(list.projects.some((p) => p.id === pid)).toBeTruthy();
  // … mais pas les paramètres ni le budget d'un projet dont il n'est pas chef
  expect((await cp.request.patch(`/api/projects/${pid}`, { data: { purchaseBudget: 1 }, headers: { Origin: origin } })).status()).toBe(403);
  // Peut créer son propre projet (et en être le chef)
  const own = await cp.request.post("/api/projects", { data: { code: `OWN-${stamp.toUpperCase()}`, name: "Projet du collègue", startDate: "2027-03-01" }, headers: { Origin: origin } });
  expect(own.status()).toBe(201);
  const ownId = ((await own.json()) as { id: string }).id;
  expect((await cp.request.patch(`/api/projects/${ownId}`, { data: { purchaseBudget: 25000 }, headers: { Origin: origin } })).status()).toBe(200);
  // Pas d'administration, pas de gestion du pool de ressources
  expect((await cp.request.get("/api/admin/users")).status()).toBe(403);
  expect((await cp.request.post("/api/resources", { data: { name: "X", type: "WORK" }, headers: { Origin: origin } })).status()).toBe(403);
  await cp.goto("/admin");
  await expect(cp).toHaveURL(/\/$/);

  // Mon compte : changement de son mot de passe
  await cp.getByRole("button", { name: /^Compte de / }).click();
  await cp.getByRole("menuitem", { name: /Mon compte/ }).click();
  const dlg = cp.getByRole("dialog", { name: "Mon compte" });
  await dlg.getByLabel("Mot de passe actuel").fill(colleague.password);
  await dlg.getByLabel("Nouveau mot de passe", { exact: true }).fill("NouveauSecret2027");
  await dlg.getByLabel("Confirmer le nouveau mot de passe").fill("NouveauSecret2027");
  await dlg.getByRole("button", { name: "Enregistrer" }).click();
  await expect(cp.getByText("Mot de passe modifié")).toBeVisible();
  await ctx.close();

  // Le nouveau mot de passe fonctionne
  const ctx2 = await browser.newContext();
  const p2 = await ctx2.newPage();
  await p2.goto("/login");
  await p2.getByLabel("Adresse e-mail").fill(colleague.email);
  await p2.getByLabel("Mot de passe").fill("NouveauSecret2027");
  await p2.getByRole("button", { name: "Se connecter" }).click();
  await expect(p2).toHaveURL(/\/$/);
  await ctx2.close();
});
