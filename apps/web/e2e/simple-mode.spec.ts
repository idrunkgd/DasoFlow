import { expect, test } from "@playwright/test";
import { createProject, login } from "./helpers";

test("mode simple : interface épurée, planning complet en quelques clics", async ({ page }) => {
  await login(page, { expert: false });
  // Navigation réduite à l'essentiel
  await expect(page.getByRole("link", { name: "Portefeuille" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Mode expert/ })).toHaveAttribute("aria-pressed", "false");

  const id = await createProject(page, `SMP-${Date.now().toString(36).toUpperCase()}`);
  await page.goto(`/projects/${id}/gantt`);
  for (const hidden of ["Liste", "Calendrier", "Risques", "Documents"]) await expect(page.getByRole("link", { name: hidden, exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Colonnes" })).toHaveCount(0);

  // 6 colonnes seulement
  const grid = page.getByRole("grid", { name: "Tableau des tâches" });
  await expect(grid.getByRole("columnheader")).toHaveCount(6);

  // Deux tâches, la seconde « commence après » la première, via le panneau simplifié
  await grid.getByText("Saisir une nouvelle tâche…").click();
  await page.keyboard.type("Étude");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Réalisation");
  await page.keyboard.press("Enter");
  await grid.getByRole("row").filter({ hasText: "Étude" }).getByRole("gridcell").nth(1).dblclick();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("3");
  await page.keyboard.press("Enter");
  await grid.getByRole("row").filter({ hasText: "Réalisation" }).getByRole("gridcell").first().click();
  await page.keyboard.press("Control+i");
  const panel = page.getByRole("complementary", { name: "Détail de la tâche" });
  await expect(panel.getByText("Dépend de")).toBeVisible();
  await expect(panel.getByText("Type de tâche")).toHaveCount(0);
  await expect(panel.getByText("Pilotée par l'effort")).toHaveCount(0);
  await panel.locator("select").filter({ hasText: "Choisir la tâche à terminer avant…" }).selectOption({ label: "1 Étude" });
  // Lundi 01/03/2027 + 3 j → la réalisation commence jeudi 04/03/2027
  await expect(grid.getByRole("row").filter({ hasText: "Réalisation" }).getByText("04/03/27").first()).toBeVisible();
  await page.screenshot({ path: "e2e/screens/simple-gantt.png" });
});
