import { expect, test } from "@playwright/test";
import { createProject, login } from "./helpers";

test("permissions vérifiées côté serveur : non-membre, lecteur, CSRF, anonyme", async ({ page, browser }) => {
  await login(page);
  const origin = new URL(page.url()).origin;
  const headers = { Origin: origin };
  const pid = await createProject(page, `PERM-${Date.now().toString(36).toUpperCase()}`);
  const stamp = Date.now().toString(36);
  const viewer = { email: `lecteur-${stamp}@example.test`, name: "Lecteur", role: "VIEWER", password: "Lecteur2026xx" };
  expect((await page.request.post("/api/admin/users", { data: viewer, headers })).status()).toBe(201);
  const users = (await (await page.request.get("/api/admin/users")).json()) as { users: { id: string; email: string }[] };
  const vid = users.users.find((u) => u.email === viewer.email)!.id;

  // Pas encore membre : projet inaccessible.
  const ctx = await browser.newContext();
  const vp = await ctx.newPage();
  await vp.goto("/login");
  await vp.getByLabel("Adresse e-mail").fill(viewer.email);
  await vp.getByLabel("Mot de passe").fill(viewer.password);
  await vp.getByRole("button", { name: "Se connecter" }).click();
  await expect(vp).toHaveURL(/\/$/);
  expect((await vp.request.get(`/api/projects/${pid}`)).status()).toBe(403);

  // Membre lecteur : lecture autorisée, écriture refusée.
  expect((await page.request.post(`/api/projects/${pid}/members`, { data: { userId: vid, role: "VIEWER" }, headers })).status()).toBe(200);
  expect((await vp.request.get(`/api/projects/${pid}`)).status()).toBe(200);
  const write = await vp.request.post(`/api/projects/${pid}/ops`, {
    data: { clientId: "t", ops: [{ op: "task.create", task: { id: crypto.randomUUID(), parentId: null, order: 1, name: "Interdit" } }] },
    headers,
  });
  expect(write.status()).toBe(403);

  // Requête d'une autre origine refusée (protection CSRF).
  const csrf = await page.request.post(`/api/projects/${pid}/ops`, { data: { clientId: "t", ops: [{ op: "task.delete", id: crypto.randomUUID() }] }, headers: { Origin: "https://evil.example" } });
  expect(csrf.status()).toBe(403);

  // Non authentifié
  const anon = await browser.newContext();
  expect((await (await anon.newPage()).request.get(`${origin}/api/projects/${pid}`)).status()).toBe(401);
  await ctx.close();
  await anon.close();
});
