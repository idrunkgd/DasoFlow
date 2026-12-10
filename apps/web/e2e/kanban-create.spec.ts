import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { createProject, login } from "./helpers";

test("Kanban : créer des tâches depuis une colonne (statut, livrable parent, enchaînement)", async ({ page }) => {
  await login(page, { expert: false });
  const id = await createProject(page, `KBC-${Date.now().toString(36).toUpperCase()}`);
  const [wp, l1, l2] = [randomUUID(), randomUUID(), randomUUID()];
  await page.request.post(`/api/projects/${id}/ops`, {
    data: {
      clientId: "e2e",
      ops: [
        { op: "task.create", task: { id: wp, parentId: null, order: 1, name: "WP1 Mécanique" } },
        { op: "task.create", task: { id: l1, parentId: wp, order: 1, name: "Livrable plans" } },
        { op: "task.create", task: { id: l2, parentId: wp, order: 2, name: "Livrable essais" } },
      ],
    },
    headers: { Origin: new URL(page.url()).origin },
  });
  await page.goto(`/projects/${id}/kanban`);
  const card = (name: string) => page.locator(".panel").filter({ hasText: name });

  // 2e colonne = premier statut du projet
  const col = page.locator("div.w-\\[272px\\]").nth(1);
  const status = (await col.locator("span.font-semibold").first().textContent())!;
  await col.getByRole("button", { name: "Ajouter une tâche" }).click();
  const form = page.getByTestId("kanban-new-task");
  await form.getByLabel("Élément parent").selectOption({ label: "1.2 Livrable essais" });
  await form.getByLabel("Nom de la nouvelle tâche").fill("Monter le banc");
  await page.keyboard.press("Enter");
  await form.getByLabel("Nom de la nouvelle tâche").fill("Lancer les essais");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await expect(form).toHaveCount(0);

  await expect(col.locator(".panel").filter({ hasText: "Monter le banc" })).toBeVisible();
  await expect(col.locator(".panel").filter({ hasText: "Lancer les essais" })).toBeVisible();
  await expect(card("Lancer les essais")).toContainText("Livrable essais");

  // Enregistré : présent après rechargement, sous le bon livrable, avec le statut de la colonne
  await page.waitForTimeout(1500);
  await page.reload();
  const col2 = page.locator("div.w-\\[272px\\]").filter({ has: page.locator("span.font-semibold", { hasText: status }) });
  await expect(col2.locator(".panel").filter({ hasText: "Monter le banc" })).toContainText("Livrable essais");
  await page.screenshot({ path: "e2e/screens/kanban-create.png" });
});
