import { expect, test } from "@playwright/test";
import { createProject, login } from "./helpers";

test("Liste des projets en cartes avec image de couverture importée", async ({ page }) => {
  await login(page);
  const code = `CRD-${Date.now().toString(36).toUpperCase()}`;
  await createProject(page, code);
  await page.goto("/projects");
  const card = page.locator(`[data-project-card="${code}"]`);
  await expect(card).toBeVisible();
  await expect(card.locator("img")).toHaveCount(0);
  await card.hover();
  await card.getByLabel(`Image du projet ${code}`).setInputFiles("e2e/fixtures-cover.png");
  await expect(card.locator("img")).toBeVisible();
  await expect.poll(async () => card.locator("img").evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(800);
  await page.mouse.move(5, 5);
  await page.screenshot({ path: "e2e/screens/projects-cards.png" });
  // Persistant, et retour à la liste
  await page.reload();
  await expect(page.locator(`[data-project-card="${code}"] img`)).toBeVisible();
  await page.getByRole("group", { name: "Affichage" }).getByRole("button", { name: "Liste" }).click();
  await expect(page.locator("table")).toBeVisible();
  await page.reload();
  await expect(page.locator("table")).toBeVisible();
  await page.getByRole("group", { name: "Affichage" }).getByRole("button", { name: "Cartes" }).click();
  // Retrait de l'image
  const c2 = page.locator(`[data-project-card="${code}"]`);
  await c2.hover();
  await c2.getByRole("button", { name: "Retirer l'image" }).click();
  await expect(c2.locator("img")).toHaveCount(0);
});
