import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { login, createProject } from "./helpers";

test("Gantt : filtres ID / Nom dans l'en-tête et info-bulles", async ({ page }) => {
  await login(page);
  const origin = new URL(page.url()).origin;
  const pid = await createProject(page, `FT${Date.now() % 100000}`);
  const ops: unknown[] = [];
  let o = 0;
  const T = (name: string, parentId: string | null) => {
    const id = randomUUID();
    ops.push({ op: "task.create", task: { id, parentId, order: ++o, name, durationMin: 2400 } });
    return id;
  };
  const wp = T("WP04 - Transfert des pièces", null);
  const red = T("Rédaction protocole", wp);
  const exe = T("Exécution du protocole", wp);
  T("Programmation robot", wp);
  const wp2 = T("WP05 - Centrage", null);
  T("Étude fonctionnelle", wp2);
  ops.push({ op: "dep.create", dep: { id: randomUUID(), predecessorId: red, successorId: exe, type: "FS", lagMin: 0 } });
  const r = await page.request.post(`/api/projects/${pid}/ops`, { data: { clientId: "e2e", ops }, headers: { Origin: origin } });
  expect(r.ok()).toBeTruthy();
  await page.goto(`/projects/${pid}/gantt`);
  const rows = page.locator('[role="grid"] [role="row"][aria-rowindex]');
  await expect(rows.filter({ hasText: "Étude fonctionnelle" })).toHaveCount(1);

  // Filtre Nom : sans accents, plusieurs mots, parents conservés
  await page.getByLabel("Filtrer la colonne Nom").fill("execution proto");
  await expect(rows.filter({ hasText: "Exécution du protocole" })).toHaveCount(1);
  await expect(rows.filter({ hasText: "WP04 - Transfert" })).toHaveCount(1);
  await expect(rows.filter({ hasText: "Rédaction protocole" })).toHaveCount(0);
  await expect(rows.filter({ hasText: "Étude fonctionnelle" })).toHaveCount(0);
  await page.screenshot({ path: "e2e/screens/gantt-filter.png", clip: { x: 248, y: 100, width: 700, height: 220 } });
  await page.getByLabel("Effacer le filtre Nom").click();
  await expect(rows.filter({ hasText: "Étude fonctionnelle" })).toHaveCount(1);

  // Filtre ID : plage
  await page.getByLabel("Filtrer la colonne ID").fill("2-3");
  await expect(rows.filter({ hasText: "Rédaction protocole" })).toHaveCount(1);
  await expect(rows.filter({ hasText: "Programmation robot" })).toHaveCount(0);
  await page.getByLabel("Filtrer la colonne ID").press("Escape");
  await expect(rows.filter({ hasText: "Programmation robot" })).toHaveCount(1);

  // Info-bulle sur la colonne Prédécesseurs
  await page.getByRole("button", { name: /Colonnes/ }).click();
  const box = page.getByRole("checkbox", { name: /Prédécesseurs/ });
  if (!(await box.isChecked())) await box.check();
  await page.getByRole("button", { name: /Colonnes/ }).click();
  await expect(box).toBeHidden();
  const exeRow = rows.filter({ hasText: "Exécution du protocole" });
  const predCell = exeRow.locator('[role="gridcell"]').filter({ hasText: /^2$/ });
  await predCell.scrollIntoViewIfNeeded();
  await page.waitForTimeout(200);
  const bb = (await predCell.boundingBox())!;
  await page.mouse.move(bb.x + 4, bb.y + 4);
  await page.mouse.move(bb.x + 8, bb.y + 8);
  const tip = page.locator("[data-gantt-tip]");
  await expect(tip).toContainText("Rédaction protocole");
  await expect(tip).toContainText("Fin → Début");
  await page.mouse.move(5, 5);
  await expect(tip).toHaveCount(0);

  // Info-bulle sur une barre du Gantt
  const bar = page.locator(`[data-bar-id="${exe}"]`);
  const bb2 = (await bar.boundingBox())!;
  await page.mouse.move(bb2.x + 4, bb2.y + 4);
  await page.mouse.move(bb2.x + 8, bb2.y + 6);
  await expect(tip).toContainText("Exécution du protocole");
  await page.screenshot({ path: "e2e/screens/gantt-tip.png" });
});
