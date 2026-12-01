import { expect, test } from "@playwright/test";
import { login } from "./helpers";

test("export PDF du Gantt (A3 et A4) depuis le projet de démonstration", async ({ page }) => {
  await login(page, { expert: false });
  await page.getByRole("link", { name: "Développement d'une cellule robotisée" }).click();
  await page.getByRole("link", { name: "Gantt" }).click();
  await expect(page.getByRole("grid", { name: "Tableau des tâches" })).toBeVisible();

  for (const [label, file] of [
    ["Télécharger le PDF (A3 paysage)", "e2e/screens/gantt-a3.pdf"],
    ["Télécharger le PDF (A4 paysage)", "e2e/screens/gantt-a4.pdf"],
  ] as const) {
    await page.getByRole("button", { name: "PDF", exact: true }).click();
    const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("menuitem", { name: label }).click()]);
    expect(dl.suggestedFilename()).toMatch(/-gantt\.pdf$/);
    await dl.saveAs(file);
  }
});
