import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { login, createProject } from "./helpers";

const visibleDays = (page: Page) =>
  page.locator("[data-gantt-navigator]").evaluate((el) => {
    const t = el.getAttribute("aria-valuetext") ?? "";
    return t;
  });

test("Gantt : zoom par durée, Ctrl+molette et fenêtre glissante", async ({ page }) => {
  await login(page);
  const origin = new URL(page.url()).origin;
  const pid = await createProject(page, `ZM${Date.now() % 100000}`);
  const ops: unknown[] = [];
  let o = 0;
  const wp = randomUUID();
  ops.push({ op: "task.create", task: { id: wp, parentId: null, order: ++o, name: "WP01 - Lot", durationMin: 0 } });
  for (let i = 0; i < 6; i++) ops.push({ op: "task.create", task: { id: randomUUID(), parentId: wp, order: ++o, name: `Tâche ${i}`, durationMin: 480 * 40, constraintType: "SNET", constraintDate: `2027-0${i + 1}-04T08:00` } });
  expect((await page.request.post(`/api/projects/${pid}/ops`, { data: { clientId: "e2e", ops }, headers: { Origin: origin } })).ok()).toBeTruthy();
  await page.goto(`/projects/${pid}/gantt`);
  const nav = page.locator("[data-gantt-navigator]");
  await expect(nav).toBeVisible();
  const scroller = page.getByLabel("Diagramme de Gantt");
  const days = () => scroller.evaluate((el) => el.clientWidth) as Promise<number>;
  const pxPerDay = async () => {
    const t = await page.locator(".absolute.top-0.h-full").first().count();
    return t;
  };
  void pxPerDay;
  const span = async () => {
    const v = (await nav.getAttribute("aria-valuetext"))!;
    const [a, b] = v.split("→").map((x) => x.trim());
    return [a, b];
  };

  // Boutons de durée
  await page.getByRole("button", { name: "4 mois" }).click();
  await expect(page.getByRole("button", { name: "4 mois" })).toHaveClass(/text-brand/);
  await page.getByRole("button", { name: "2 sem." }).click();
  await expect(page.getByRole("button", { name: "2 sem." })).toHaveClass(/text-brand/);
  await page.getByRole("button", { name: "Projet", exact: true }).click();
  const [a1, b1] = await span();
  expect(a1).not.toEqual(b1);

  // Ctrl + molette : zoom avant autour du pointeur
  await page.getByRole("button", { name: "1 an" }).click();
  const before = Number(await nav.getAttribute("aria-valuenow"));
  const box = (await scroller.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + 200);
  await page.keyboard.down("Control");
  for (let i = 0; i < 5; i++) await page.mouse.wheel(0, -100);
  await page.keyboard.up("Control");
  await expect(page.getByRole("button", { name: "1 an" })).not.toHaveClass(/text-brand/);
  await expect.poll(async () => Number(await nav.getAttribute("aria-valuenow"))).toBeGreaterThan(before);

  // Fenêtre glissante : glisser déplace la vue
  const win = page.locator("[data-nav-window]");
  const wb = (await win.boundingBox())!;
  const left0 = await scroller.evaluate((el) => el.scrollLeft);
  await page.mouse.move(wb.x + wb.width / 2, wb.y + wb.height / 2);
  await page.mouse.down();
  await page.mouse.move(wb.x + wb.width / 2 + 60, wb.y + wb.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect.poll(() => scroller.evaluate((el) => el.scrollLeft)).toBeGreaterThan(left0 + 50);

  // Tirer le bord droit : zoom arrière (plus de jours visibles)
  const nb = (await nav.boundingBox())!;
  const wb2 = (await win.boundingBox())!;
  const before2 = await nav.getAttribute("aria-valuetext");
  await page.mouse.move(wb2.x + wb2.width - 1, nb.y + nb.height / 2);
  await page.mouse.down();
  await page.mouse.move(wb2.x + wb2.width + 120, nb.y + nb.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect.poll(() => nav.getAttribute("aria-valuetext")).not.toEqual(before2);
  const wb3 = (await win.boundingBox())!;
  expect(wb3.width).toBeGreaterThan(wb2.width + 80);
  expect(Math.abs(wb3.x - wb2.x)).toBeLessThan(4);
  void days;
  await page.screenshot({ path: "e2e/screens/gantt-zoom.png" });
});
