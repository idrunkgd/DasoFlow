import { expect, test } from "@playwright/test";
import { createProject, login } from "./helpers";

test("achats depuis le Mind Map (Alt+A), tableau, budget et export", async ({ page }) => {
  await login(page, { expert: false });
  const id = await createProject(page, `ACH-${Date.now().toString(36).toUpperCase()}`);
  await page.goto(`/projects/${id}/mindmap`);
  const canvas = page.locator("[data-mindmap-canvas]");
  await expect(canvas).toBeVisible();

  // Une tâche « Robotique » sous la racine
  await page.locator('[data-node-id="__root"]').click();
  await page.keyboard.press("Tab");
  await page.keyboard.type("Robotique");
  await page.keyboard.press("Enter");
  await expect(page.locator('[data-node-id]').filter({ hasText: "Robotique" })).toBeVisible();

  // Alt+A : nouvel achat sous la tâche sélectionnée, la fiche s'ouvre sur le libellé
  await page.keyboard.press("Alt+KeyA");
  const panel = page.getByRole("complementary", { name: "Détail de l'achat" });
  await expect(panel).toBeVisible();
  await expect(panel.getByText("sous 1 Robotique")).toBeVisible();
  await page.keyboard.type("Robot ABB IRB 1300");
  await page.keyboard.press("Enter"); // → montant
  await page.keyboard.type("46500");
  await page.keyboard.press("Enter"); // → date
  await panel.getByLabel("Date de dépense").fill("2027-04-15");
  await panel.getByPlaceholder(/ABB, Rexel/).fill("ABB");
  await panel.getByPlaceholder(/ABB, Rexel/).press("Enter"); // → référence
  await page.keyboard.type("PO-2027-001");
  await page.keyboard.press("Enter");
  await panel.getByRole("radio", { name: "Commandé" }).click();
  const node = page.locator('[data-kind="purchase"]');
  await expect(node).toContainText("Robot ABB IRB 1300");
  await expect(node).toContainText("46 500 €");
  await page.screenshot({ path: "e2e/screens/mindmap-purchase.png" });
  await panel.getByRole("button", { name: "Terminé" }).click();
  await expect(panel).toHaveCount(0);

  // Deuxième achat, au clavier depuis le nœud achat (Entrée = achat suivant sous la même tâche)
  await node.click();
  await page.keyboard.press("Enter");
  await expect(panel).toBeVisible();
  await page.keyboard.type("Préhenseur");
  await page.keyboard.press("Enter");
  await page.keyboard.type("6900");
  await page.keyboard.press("Enter");
  await panel.getByLabel("Date de dépense").fill("2027-05-10");
  await panel.getByRole("button", { name: "Terminé" }).click();
  await expect(page.locator('[data-kind="purchase"]')).toHaveCount(2);

  // Onglet Achats : tableau, totaux, budget
  await page.getByRole("link", { name: "Achats" }).click();
  const table = page.getByRole("region", { name: "Tableau des achats" }).or(page.locator('section[aria-label="Tableau des achats"]'));
  await expect(table.locator("[data-purchase-row]")).toHaveCount(2);
  await expect(table.locator("tfoot")).toContainText("53 400 €");
  await page.getByRole("button", { name: /Définir le budget/ }).click();
  await page.getByLabel("Budget initial des achats").fill("60000");
  await page.getByLabel("Budget initial des achats").press("Enter");
  await expect(page.getByText("Reste disponible").first()).toBeVisible();
  await expect(page.locator('section[aria-label="Budget des achats"]')).toContainText("6 600 €");
  await expect(page.getByText("Cumul des achats")).toBeVisible();
  await expect(page.getByText("Dépenses par mois")).toBeVisible();
  // Répartition par lot en haut, à côté des deux graphiques ; le tableau seul en dessous, sur toute la largeur
  await page.setViewportSize({ width: 1470, height: 900 });
  const lotBox = (await page.locator('section[aria-labelledby="lot-title"]').boundingBox())!;
  const monthBox = (await page.locator('section[aria-labelledby="month-title"]').boundingBox())!;
  const tableBox = (await table.boundingBox())!;
  expect(Math.abs(lotBox.y - monthBox.y)).toBeLessThan(2);
  expect(lotBox.x).toBeGreaterThan(monthBox.x);
  expect(tableBox.y).toBeGreaterThan(lotBox.y + lotBox.height);
  expect(tableBox.width).toBeGreaterThan(lotBox.x + lotBox.width - tableBox.x - 2);
  await page.waitForTimeout(300);
  await page.screenshot({ path: "e2e/screens/purchases-view.png", fullPage: true });

  // Édition directe dans le tableau : le montant du préhenseur passe à 16 900 € → dépassement
  const row = table.locator("[data-purchase-row]").filter({ has: page.locator('input[value="Préhenseur"]') });
  const amount = row.locator('input[type="number"]');
  await amount.fill("16900");
  await amount.press("Enter");
  await expect(page.getByText("Dépassement du budget")).toBeVisible();
  await expect(page.locator('section[aria-label="Budget des achats"]')).toContainText("3 400 €");

  // Export Excel
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Excel" }).click()]);
  expect(dl.suggestedFilename()).toMatch(/-achats\.xlsx$/);
  await dl.saveAs("e2e/screens/achats.xlsx");

  // Retour au Mind Map : glisser l'achat sur la racine le rattache au projet
  await page.getByRole("link", { name: "Mind Map" }).click();
  const n2 = page.locator('[data-kind="purchase"]').filter({ hasText: "Préhenseur" });
  const root = page.locator('[data-node-id="__root"]');
  const a = (await n2.boundingBox())!;
  const b = (await root.boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 12 });
  await page.mouse.up();
  await n2.dblclick();
  await expect(panel.getByText("au niveau du projet")).toBeVisible();

  // Suppr supprime l'achat sélectionné ; Ctrl+Z le restaure
  await page.keyboard.press("Escape");
  await n2.click();
  await page.keyboard.press("Delete");
  await expect(page.locator('[data-kind="purchase"]')).toHaveCount(1);
  await page.keyboard.press("Control+z");
  await expect(page.locator('[data-kind="purchase"]')).toHaveCount(2);
});
