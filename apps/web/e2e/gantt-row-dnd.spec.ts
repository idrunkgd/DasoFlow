import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { login, createProject } from "./helpers";

test("Gantt : glisser-déposer des lignes (la descendance suit)", async ({ page }) => {
  await login(page);
  const origin = new URL(page.url()).origin;
  const pid = await createProject(page, `DD${Date.now() % 100000}`);
  const ops: unknown[] = [];
  let o = 0;
  const T = (name: string, parentId: string | null) => {
    const id = randomUUID();
    ops.push({ op: "task.create", task: { id, parentId, order: ++o, name, durationMin: 480 } });
    return id;
  };
  const wp4 = T("WP04 - Transfert", null);
  const l1 = T("WP04-L01 - Accessibilité", wp4);
  T("Positionnement", l1);
  T("Test de reach", l1);
  const l3 = T("WP04-L03 - Préhenseur", wp4);
  T("Conception", l3);
  const wp5 = T("WP05 - Centrage", null);
  T("WP05-L01 - Étude", wp5);
  expect((await page.request.post(`/api/projects/${pid}/ops`, { data: { clientId: "e2e", ops }, headers: { Origin: origin } })).ok()).toBeTruthy();
  await page.goto(`/projects/${pid}/gantt`);

  const row = (name: string) => page.locator('[role="grid"] [role="row"][data-row-id]').filter({ hasText: name }).first();
  const grip = (name: string) => row(name).locator("div[draggable=true]");
  const order = async () => (await page.locator('[role="grid"] [role="row"][data-row-id] [role="gridcell"]:nth-child(4)').allInnerTexts()).map((x) => x.trim());
  await expect(row("Conception")).toBeVisible();
  // Capture pendant le glisser (repère de dépôt)
  {
    const g = (await grip("WP04-L03").boundingBox())!;
    const t = (await row("WP04-L01").boundingBox())!;
    await page.mouse.move(g.x + 8, g.y + 8);
    await page.mouse.down();
    await page.mouse.move(t.x + 200, t.y + 4, { steps: 8 });
    await page.mouse.move(t.x + 201, t.y + 3, { steps: 2 });
    await page.screenshot({ path: "e2e/screens/gantt-dnd.png", clip: { x: 248, y: 140, width: 640, height: 260 } });
    await page.mouse.up();
  }

  // 1. Livrable L03 déposé avant L01 : sa tâche suit (glisser à la souris ci-dessus)
  const b1 = (await row("WP04-L01").boundingBox())!;
  await expect.poll(order).toEqual(["WP04 - Transfert", "WP04-L03 - Préhenseur", "Conception", "WP04-L01 - Accessibilité", "Positionnement", "Test de reach", "WP05 - Centrage", "WP05-L01 - Étude"]);
  expect(b1.height).toBeGreaterThan(0);

  // 2. Livrable L01 déposé dans WP05 (milieu de la ligne) : devient enfant de WP05 avec ses tâches
  await grip("WP04-L01").dragTo(row("WP05 - Centrage"), { targetPosition: { x: 200, y: 15 } });
  await expect.poll(order).toEqual(["WP04 - Transfert", "WP04-L03 - Préhenseur", "Conception", "WP05 - Centrage", "WP05-L01 - Étude", "WP04-L01 - Accessibilité", "Positionnement", "Test de reach"]);

  // 3. Workpackage WP05 déposé avant WP04 : tout le bloc suit
  await grip("WP05 - Centrage").dragTo(row("WP04 - Transfert"), { targetPosition: { x: 200, y: 3 } });
  await expect.poll(order).toEqual(["WP05 - Centrage", "WP05-L01 - Étude", "WP04-L01 - Accessibilité", "Positionnement", "Test de reach", "WP04 - Transfert", "WP04-L03 - Préhenseur", "Conception"]);

  // Annuler (Ctrl+Z) revient à l'état précédent
  await page.keyboard.press("Control+z");
  await expect.poll(order).toEqual(["WP04 - Transfert", "WP04-L03 - Préhenseur", "Conception", "WP05 - Centrage", "WP05-L01 - Étude", "WP04-L01 - Accessibilité", "Positionnement", "Test de reach"]);

  // Persisté côté serveur
  const s = (await (await page.request.get(`/api/projects/${pid}`)).json()).snapshot;
  expect(s.tasks.find((t: { id: string }) => t.id === l1).parentId).toBe(wp5);
  expect(s.tasks.find((t: { id: string }) => t.id === l3).parentId).toBe(wp4);
});
