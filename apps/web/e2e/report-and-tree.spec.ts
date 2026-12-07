import { expect, test } from "@playwright/test";
import { createProject, login, openDemo } from "./helpers";

const SHOTS = process.env.E2E_SHOTS;

test("Gantt : liaison et sélection depuis l'arborescence de gauche", async ({ page }) => {
  await login(page, { expert: false });
  const id = await createProject(page, `TREE-${Date.now().toString(36).toUpperCase()}`);
  await page.goto(`/projects/${id}/gantt`);
  const grid = page.getByRole("grid", { name: "Tableau des tâches" });
  await grid.getByText("Saisir une nouvelle tâche…").click();
  await page.keyboard.type("Étude");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Réalisation");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  const etude = grid.getByRole("row").filter({ hasText: "Étude" });
  const realisation = grid.getByRole("row").filter({ hasText: "Réalisation" });
  await expect(realisation.getByText("01/03/27").first()).toBeVisible();

  // Sélection d'une ligne : la barre correspondante est mise en évidence dans le planning
  await realisation.getByRole("gridcell").first().click();
  await expect(realisation).toHaveAttribute("aria-selected", "true");

  // Mode liaison : clic sur les lignes de l'arborescence (pas sur les barres)
  await page.getByRole("button", { name: "Lier", exact: true }).click();
  await etude.getByRole("gridcell").first().click();
  await expect(page.getByText(/Cliquez sur la tâche qui suit/)).toBeVisible();
  await realisation.getByRole("gridcell").first().click();
  await expect(realisation.getByText("02/03/27").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(page.getByText(/Mode liaison/)).toHaveCount(0);
});

test("Mind Map : un nom long s'affiche en entier sur plusieurs lignes", async ({ page }) => {
  await login(page, { expert: false });
  const id = await createProject(page, `MML-${Date.now().toString(36).toUpperCase()}`);
  const long = "Validation finale de la cellule robotisée avec le client et réception provisoire des installations électriques";
  const res = await page.request.post(`/api/projects/${id}/ops`, {
    data: { ops: [{ op: "task.create", task: { id: crypto.randomUUID(), parentId: null, order: 1, name: long } }], clientId: "e2e" },
    headers: { Origin: new URL(page.url()).origin },
  });
  expect(res.ok()).toBeTruthy();
  await page.goto(`/projects/${id}/mindmap`);
  const label = page.locator(".react-flow__node").filter({ hasText: "Validation finale" }).locator("span").filter({ hasText: long });
  await expect(label).toBeVisible();
  // Le texte complet est visible : aucune coupure (scrollWidth ≤ clientWidth) et il tient sur plusieurs lignes
  const m = await label.evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth, h: el.getBoundingClientRect().height, nodeH: el.closest(".react-flow__node")!.getBoundingClientRect().height }));
  expect(m.sw).toBeLessThanOrEqual(m.cw + 1);
  expect(m.h).toBeGreaterThan(30);
  expect(m.nodeH).toBeGreaterThan(m.h);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/mindmap-long.png` });
});

test("Rapport de statut : aperçu, sections, export PowerPoint et PDF", async ({ page }) => {
  await login(page);
  await openDemo(page, "report");
  await expect(page.getByRole("heading", { name: "Rapport de statut" })).toBeVisible();
  const preview = page.getByLabel("Aperçu des slides");
  await expect(preview.locator("[data-slide=title]")).toBeVisible();
  await expect(preview.locator("[data-slide=summary]")).toBeVisible();
  const wpSlides = preview.locator("[data-slide^=wp-]");
  const n = await wpSlides.count();
  expect(n).toBeGreaterThan(1);

  // Commentaire global repris sur la synthèse
  await page.getByPlaceholder("Faits marquants de la période…").fill("Réception usine validée par le client");
  await expect(preview.locator("[data-slide=summary]").getByText("Réception usine validée par le client")).toBeVisible();

  // Exclure un workpackage
  const firstWp = page.getByLabel(/^Inclure /).first();
  await firstWp.uncheck();
  await expect(wpSlides).toHaveCount(n - 1);
  await firstWp.check();

  // Désactiver une section
  await page.getByText("Chemin critique", { exact: true }).click();
  await expect(preview.locator("[data-slide^=critical]")).toHaveCount(0);
  await page.getByText("Chemin critique", { exact: true }).click();

  if (SHOTS) {
    const all = preview.locator("[data-slide]");
    const count = await all.count();
    for (let i = 0; i < count; i++) {
      const key = await all.nth(i).getAttribute("data-slide");
      await all.nth(i).scrollIntoViewIfNeeded();
      await all.nth(i).locator("xpath=../..").screenshot({ path: `${SHOTS}/slide-${String(i + 1).padStart(2, "0")}-${key}.png` });
    }
  }

  const [pptx] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "PowerPoint" }).click()]);
  expect(pptx.suggestedFilename()).toMatch(/_Rapport_statut_\d{4}-\d{2}-\d{2}\.pptx$/);
  if (SHOTS) await pptx.saveAs(`${SHOTS}/${pptx.suggestedFilename()}`);
  const [pdf] = await Promise.all([page.waitForEvent("download", { timeout: 60_000 }), page.getByRole("button", { name: "PDF" }).click()]);
  expect(pdf.suggestedFilename()).toMatch(/\.pdf$/);
  if (SHOTS) await pdf.saveAs(`${SHOTS}/${pdf.suggestedFilename()}`);
});

test("Rapport : présentation web dans un nouvel onglet (clavier, vue d'ensemble, réglages en direct)", async ({ page }) => {
  await login(page);
  await openDemo(page, "report");
  const [deck] = await Promise.all([page.context().waitForEvent("page"), page.getByRole("link", { name: "Présenter (web)" }).click()]);
  await deck.waitForLoadState();
  await expect(deck).toHaveURL(/\/present\/[^/?]+\?date=\d{4}-\d{2}-\d{2}/);
  await expect(deck.locator("[data-slide=title]")).toBeVisible();
  const counter = deck.getByTestId("slide-counter");
  await expect(counter).toHaveText(/^1 \/ \d+$/);
  const total = Number((await counter.textContent())!.split("/")[1]);
  await deck.keyboard.press("ArrowRight");
  await expect(deck.locator("[data-slide=summary]")).toBeVisible();
  await expect(deck).toHaveURL(/#2$/);
  if (SHOTS) await deck.screenshot({ path: `${SHOTS}/present-summary.png` });
  await deck.keyboard.press("End");
  await expect(counter).toHaveText(`${total} / ${total}`);
  // Vue d'ensemble puis retour sur une slide
  await deck.keyboard.press("g");
  await expect(deck.getByRole("list", { name: "Vue d'ensemble des slides" })).toBeVisible();
  if (SHOTS) await deck.screenshot({ path: `${SHOTS}/present-overview.png` });
  await deck.getByRole("listitem").nth(2).click();
  await expect(counter).toHaveText(`3 / ${total}`);
  // Un commentaire saisi dans l'onglet Rapport apparaît dans la présentation sans recharger
  await deck.keyboard.press("Home");
  await deck.keyboard.press("ArrowRight");
  await page.getByPlaceholder("Faits marquants de la période…").fill("Commentaire en direct");
  await expect(deck.locator("[data-slide=summary]").getByText("Commentaire en direct")).toBeVisible();
});
