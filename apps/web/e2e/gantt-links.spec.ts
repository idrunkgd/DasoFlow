import { expect, test } from "@playwright/test";
import { createProject, login } from "./helpers";

test("liens au clic dans le Gantt, puis type et décalage (SS+5j, FS+5j)", async ({ page }) => {
  await login(page, { expert: false });
  const id = await createProject(page, `LNK-${Date.now().toString(36).toUpperCase()}`);
  await page.goto(`/projects/${id}/gantt`);
  const grid = page.getByRole("grid", { name: "Tableau des tâches" });

  await grid.getByText("Saisir une nouvelle tâche…").click();
  await page.keyboard.type("Étude");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Réalisation");
  await page.keyboard.press("Enter");
  await grid.getByRole("row").filter({ hasText: "Étude" }).getByRole("gridcell").nth(1).dblclick();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("3");
  await page.keyboard.press("Enter");
  const realisation = grid.getByRole("row").filter({ hasText: "Réalisation" });
  await expect(realisation.getByText("01/03/27").first()).toBeVisible();

  // Mode liaison : clic sur Étude, puis sur Réalisation
  await page.getByRole("button", { name: "Lier", exact: true }).click();
  await expect(page.getByText(/Mode liaison/)).toBeVisible();
  const bars = page.locator("svg [data-bar-id] rect");
  await bars.nth(0).click();
  await expect(page.getByText(/Cliquez sur la tâche qui suit/)).toBeVisible();
  await bars.nth(1).click();
  // Lundi 01/03/2027 + 3 j → jeudi 04/03/2027
  await expect(realisation.getByText("04/03/27").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(page.getByText(/Mode liaison/)).toHaveCount(0);

  // Clic sur la flèche : passage en Début → Début + 5 jours
  const hit = page.locator("svg path").filter({ has: page.locator("title", { hasText: "Cliquer pour modifier" }) });
  const box = (await hit.boundingBox())!;
  // Le tracé est fin : on cherche un point qui touche bien la zone cliquable de la flèche
  const pt = await page.evaluate(([bx, by, bw, bh]) => {
    for (let y = by; y < by + bh; y += 2) for (let x = bx; x < bx + bw; x += 2) {
      const el = document.elementFromPoint(x, y);
      if (el?.tagName === "path" && el.getAttribute("stroke") === "transparent") return { x, y };
    }
    return null;
  }, [box.x, box.y, box.width, box.height]);
  expect(pt).not.toBeNull();
  await page.mouse.click(pt!.x, pt!.y);
  const dlg = page.getByRole("dialog", { name: "Modifier le lien" });
  await expect(dlg).toBeVisible();
  await dlg.locator("select").selectOption("SS");
  await dlg.getByRole("spinbutton").fill("5");
  await dlg.getByRole("spinbutton").press("Enter");
  // SS+5j : 5 jours ouvrés après le début (lundi 01/03) → lundi 08/03/2027
  await expect(realisation.getByText("08/03/27").first()).toBeVisible();
  await expect(dlg.getByText("Réalisation commence 5 j après le début de Étude")).toBeVisible();
  await page.screenshot({ path: "e2e/screens/gantt-link-popover.png" });
  await dlg.getByRole("button", { name: "Fermer" }).click();

  // Même chose depuis la fiche tâche : Fin → Début + 5 j → jeudi 11/03/2027
  await realisation.getByRole("gridcell").first().click();
  await page.keyboard.press("Control+i");
  const panel = page.getByRole("complementary", { name: "Détail de la tâche" });
  await expect(panel.getByText("Dépend de")).toBeVisible();
  await panel.getByTitle("Type de lien").selectOption("FS");
  await expect(realisation.getByText("11/03/27").first()).toBeVisible();
  await expect(panel.getByText("Réalisation commence 5 j après la fin de Étude")).toBeVisible();
  await page.screenshot({ path: "e2e/screens/simple-panel-links.png" });
});

test("lien par glisser-déposer depuis la poignée, lâché sur la barre ou sur la ligne de la tâche", async ({ page }) => {
  await login(page, { expert: false });
  const id = await createProject(page, `DRG-${Date.now().toString(36).toUpperCase()}`);
  await page.goto(`/projects/${id}/gantt`);
  const grid = page.getByRole("grid", { name: "Tableau des tâches" });
  await grid.getByText("Saisir une nouvelle tâche…").click();
  for (const n of ["Étude", "Réalisation", "Essais"]) {
    await page.keyboard.type(n);
    await page.keyboard.press("Enter");
  }
  await grid.getByRole("row").filter({ hasText: "Étude" }).getByRole("gridcell").nth(1).dblclick();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("3");
  await page.keyboard.press("Enter");

  const bars = page.locator("svg [data-bar-id] > rect:first-of-type");
  const drag = async (from: number, to: { x: number; y: number }) => {
    const b = (await bars.nth(from).boundingBox())!;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    const handle = { x: b.x + b.width + 8, y: b.y + b.height / 2 };
    await page.mouse.move(handle.x, handle.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 8 });
    await page.mouse.up();
  };

  // 1) Lâché exactement sur la barre de « Réalisation »
  const r = (await bars.nth(1).boundingBox())!;
  await drag(0, { x: r.x + r.width / 2, y: r.y + r.height / 2 });
  const realisation = grid.getByRole("row").filter({ hasText: "Réalisation" });
  await expect(realisation.getByText("04/03/27").first()).toBeVisible();

  // 2) Lâché à côté de la barre, mais sur la ligne de « Essais »
  const e = (await bars.nth(2).boundingBox())!;
  await drag(1, { x: e.x + e.width + 250, y: e.y + e.height / 2 });
  await expect(grid.getByRole("row").filter({ hasText: "Essais" }).getByText("05/03/27").first()).toBeVisible();
});
