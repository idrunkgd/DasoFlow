import { expect, test } from "@playwright/test";
import { createProject, login } from "./helpers";

test("connexion, projet de démonstration et vues principales", async ({ page }) => {
  await login(page);
  await page.goto("/projects");
  await page.getByRole("link", { name: "Développement d'une cellule robotisée" }).click();
  await expect(page.getByText("Avancement par lot")).toBeVisible();
  await page.screenshot({ path: "e2e/screens/overview.png" });
  await page.getByRole("link", { name: "Gantt" }).click();
  await expect(page.getByRole("grid", { name: "Tableau des tâches" })).toBeVisible();
  await expect(page.getByText("Conception mécanique").first()).toBeVisible();
  await page.screenshot({ path: "e2e/screens/gantt.png" });
  await page.getByRole("link", { name: "Mind Map" }).click();
  await expect(page.locator(".react-flow__node").first()).toBeVisible();
  await page.waitForTimeout(800);
  await page.screenshot({ path: "e2e/screens/mindmap.png" });
  for (const v of ["Kanban", "Points ouverts", "Risques"]) {
    await page.getByRole("link", { name: v, exact: true }).click();
    await page.waitForTimeout(600);
    await page.screenshot({ path: `e2e/screens/${v.toLowerCase().replace(" ", "-")}.png` });
  }
});

test("Mind Map au clavier, synchronisé avec le Gantt", async ({ page }) => {
  await login(page);
  const id = await createProject(page, `E2E-${Date.now().toString(36).toUpperCase()}`);
  await page.goto(`/projects/${id}/mindmap`);
  const canvas = page.getByLabel(/Mind Map — utilisez/);
  await expect(canvas).toBeVisible();
  // Sélection de la racine (projet) puis construction du WBS uniquement au clavier.
  await page.locator(".react-flow__node").first().click();
  await page.keyboard.press("Tab");
  await page.keyboard.type("Études");
  await page.keyboard.press("Enter"); // valide
  await page.keyboard.press("Tab"); // enfant
  await page.keyboard.type("Analyse fonctionnelle");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter"); // sœur
  await page.keyboard.type("Architecture");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Shift+Tab"); // « Architecture » remonte au niveau 1
  await page.keyboard.press("Enter");
  await page.keyboard.type("Réalisation");
  await page.keyboard.press("Enter");
  await expect(page.locator(".react-flow__node")).toHaveCount(5);
  await page.waitForTimeout(500);
  await page.screenshot({ path: "e2e/screens/mindmap-keyboard.png" });

  // Annuler / rétablir
  await page.keyboard.press("Control+z");
  await expect(page.locator(".react-flow__node")).toHaveCount(5); // annule le renommage de « Réalisation »
  await page.keyboard.press("Control+Shift+z");

  // Les mêmes tâches apparaissent dans le Gantt avec un WBS hiérarchique.
  await page.getByRole("link", { name: "Gantt" }).click();
  const grid = page.getByRole("grid", { name: "Tableau des tâches" });
  await expect(grid.getByText("Analyse fonctionnelle")).toBeVisible();
  await expect(grid.getByText("1.1", { exact: true })).toBeVisible();
  // Études (1) › Analyse fonctionnelle (1.1) ; Architecture (2) ; Réalisation (3)
  await expect(grid.getByRole("row").filter({ hasText: "Architecture" }).getByText("2", { exact: true }).first()).toBeVisible();
  await expect(grid.getByRole("row").filter({ hasText: "Réalisation" }).getByText("3", { exact: true }).first()).toBeVisible();
  await page.screenshot({ path: "e2e/screens/gantt-sync.png" });

  // Persistance : après rechargement, les données viennent du serveur.
  await page.waitForTimeout(800);
  await page.reload();
  await expect(page.getByRole("grid", { name: "Tableau des tâches" }).getByText("Architecture")).toBeVisible();
});

test("Gantt : saisie type tableur, durée et prédécesseurs", async ({ page }) => {
  await login(page);
  const id = await createProject(page, `GNT-${Date.now().toString(36).toUpperCase()}`);
  await page.goto(`/projects/${id}/gantt`);
  const grid = page.getByRole("grid", { name: "Tableau des tâches" });
  await grid.getByText("Saisir une nouvelle tâche…").click();
  await page.keyboard.type("Conception");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Fabrication");
  await page.keyboard.press("Enter");
  await expect(grid.getByText("Fabrication")).toBeVisible();
  // Durée de « Conception » : 5 jours
  const row1 = grid.getByRole("row").filter({ hasText: "Conception" });
  await row1.getByRole("gridcell").nth(3).dblclick();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("5j");
  await page.keyboard.press("Enter");
  await expect(row1.getByText("5 j")).toBeVisible();
  // Prédécesseur de « Fabrication » : 1FS+2j
  const row2 = grid.getByRole("row").filter({ hasText: "Fabrication" });
  await row2.getByRole("gridcell").nth(6).dblclick();
  await page.keyboard.type("1FS+2j");
  await page.keyboard.press("Enter");
  await expect(row2.getByText("1FS+2j")).toBeVisible();
  // 01/03/2027 (lundi) + 5 j = ven. 05/03 ; +2 j de décalage → début mer. 10/03
  await expect(row2.getByText("10/03/27").first()).toBeVisible();
  await page.screenshot({ path: "e2e/screens/gantt-edit.png" });
});
