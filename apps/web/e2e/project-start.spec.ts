import { expect, test } from "@playwright/test";
import { createProject, login } from "./helpers";

test("une tâche placée avant le début du projet fait reculer ce début", async ({ page }) => {
  await login(page, { expert: false });
  const id = await createProject(page, `PST-${Date.now().toString(36).toUpperCase()}`);
  await page.goto(`/projects/${id}/gantt`);
  const grid = page.getByRole("grid", { name: "Tableau des tâches" });
  await grid.getByText("Saisir une nouvelle tâche…").click();
  await page.keyboard.type("Préparation");
  await page.keyboard.press("Enter");
  const row = grid.getByRole("row").filter({ hasText: "Préparation" });
  await expect(row.getByText("01/03/27").first()).toBeVisible();

  await row.getByRole("gridcell").filter({ hasText: "01/03/27" }).first().dblclick();
  const input = page.locator("input[type=date]");
  await input.fill("2027-02-15");
  await input.press("Enter");
  await expect(page.getByText(/Début du projet avancé au 15\/02\/2027/)).toBeVisible();
  await expect(row.getByText("15/02/27").first()).toBeVisible();

  // Enregistré côté serveur : toujours là après rechargement
  await page.waitForTimeout(1500);
  await page.reload();
  await expect(grid.getByRole("row").filter({ hasText: "Préparation" }).getByText("15/02/27").first()).toBeVisible();
});
