import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { createProject, login } from "./helpers";

test("Gantt : replier tout le projet par niveau ; le panneau de détail suit la tâche cliquée", async ({ page }) => {
  await login(page);
  const id = await createProject(page, `LVL-${Date.now().toString(36).toUpperCase()}`);
  const ops: object[] = [];
  let o = 0;
  const T = (name: string, parentId: string | null) => { const tid = randomUUID(); ops.push({ op: "task.create", task: { id: tid, parentId, order: ++o, name } }); return tid; };
  for (const w of [1, 2]) {
    const wp = T(`WP0${w} - Lot ${w}`, null);
    for (const l of [1, 2]) {
      const lv = T(`WP0${w}-L0${l} - Livrable ${w}.${l}`, wp);
      const t = T(`Tâche ${w}.${l}.1`, lv);
      T(`Sous-tâche ${w}.${l}.1.1`, t);
      T(`Tâche ${w}.${l}.2`, lv);
    }
  }
  const r = await page.request.post(`/api/projects/${id}/ops`, { data: { clientId: "e2e", ops }, headers: { Origin: new URL(page.url()).origin } });
  expect(r.ok()).toBeTruthy();
  await page.goto(`/projects/${id}/gantt`);
  const grid = page.getByRole("grid", { name: "Tableau des tâches" });
  const rows = grid.getByRole("row").filter({ hasText: /Lot|Livrable|Tâche|Sous-tâche/ });
  await expect(rows).toHaveCount(18);
  const levels = page.getByRole("group", { name: "Niveau d'affichage" });
  await levels.getByRole("button", { name: "Workpackages" }).click();
  await expect(rows).toHaveCount(2);
  await levels.getByRole("button", { name: "Livrables" }).click();
  await expect(rows).toHaveCount(6);
  await expect(levels.getByRole("button", { name: "Livrables" })).toHaveAttribute("aria-pressed", "true");
  await levels.getByRole("button", { name: "Tâches" }).click();
  await expect(rows).toHaveCount(14);
  await levels.getByRole("button", { name: "Tout" }).click();
  await expect(rows).toHaveCount(18);
  // Raccourci clavier Alt+1
  await grid.getByText("Lot 1").click();
  await page.keyboard.press("Alt+Digit1");
  await expect(rows).toHaveCount(2);
  await expect(levels.getByRole("button", { name: "Workpackages" })).toHaveAttribute("aria-pressed", "true");
  await page.mouse.move(600, 600);
  await page.screenshot({ path: "e2e/screens/gantt-levels.png" });
  await page.keyboard.press("Alt+Digit4");
  await expect(rows).toHaveCount(18);

  // Panneau de détail : il suit la tâche cliquée (simple clic) puis la ligne active au clavier
  await grid.getByRole("row").filter({ hasText: "Tâche 1.1.2" }).getByRole("gridcell").first().click();
  await page.keyboard.press("Control+i");
  const panel = page.getByRole("complementary", { name: "Détail de la tâche" });
  await expect(panel.locator("input").first()).toHaveValue("Tâche 1.1.2");
  await grid.getByRole("row").filter({ hasText: "Livrable 2.2" }).getByRole("gridcell").first().click();
  await expect(panel.locator("input").first()).toHaveValue("WP02-L02 - Livrable 2.2");
  await page.keyboard.press("ArrowDown");
  await expect(panel.locator("input").first()).toHaveValue("Tâche 2.2.1");
  await page.screenshot({ path: "e2e/screens/gantt-panel-follow.png" });
});
