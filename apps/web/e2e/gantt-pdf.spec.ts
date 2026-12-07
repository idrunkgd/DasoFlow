import { expect, test } from "@playwright/test";
import { login, openDemo } from "./helpers";

test("export PDF du Gantt (A3 et A4) depuis le projet de démonstration", async ({ page }) => {
  await login(page, { expert: false });
  await openDemo(page, "gantt");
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

test("menu PDF entièrement visible même sur un écran étroit (non coupé par la barre d'outils)", async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 });
  await login(page, { expert: false });
  await openDemo(page, "gantt");
  await page.getByRole("button", { name: "PDF", exact: true }).click();
  const items = page.getByRole("menuitem");
  await expect(items).toHaveCount(3);
  // Chaque entrée doit être réellement au premier plan à son emplacement (pas masquée ni coupée)
  for (let i = 0; i < 3; i++) {
    const onTop = await items.nth(i).evaluate((el) => {
      const r = el.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return !!hit && (hit === el || el.contains(hit)) && r.bottom <= window.innerHeight && r.right <= window.innerWidth;
    });
    expect(onTop).toBeTruthy();
  }
  await page.waitForTimeout(400);
  await page.screenshot({ path: "e2e/screens/gantt-pdf-menu.png" });
  await page.keyboard.press("Escape");
  await expect(items).toHaveCount(0);
});

test("export PDF du Gantt : choix des workpackages à imprimer, un par page", async ({ page }) => {
  await login(page, { expert: false });
  await openDemo(page, "gantt");
  await expect(page.getByRole("grid", { name: "Tableau des tâches" })).toBeVisible();
  await page.getByRole("button", { name: "PDF", exact: true }).click();
  const group = page.getByRole("group", { name: "Workpackages à imprimer" });
  // 8 workpackages + l'option « un par page »
  await expect(group.getByRole("checkbox")).toHaveCount(9);
  await group.getByRole("button", { name: "Aucun" }).click();
  await expect(page.getByRole("menuitem", { name: "Télécharger le PDF (A3 paysage)" })).toBeDisabled();
  await group.getByText("2 Mécanique").click();
  await group.getByText("4 Robotique").click();
  await page.getByText("Un workpackage par page").click();
  await page.screenshot({ path: "e2e/screens/gantt-pdf-wp-menu.png" });
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("menuitem", { name: "Télécharger le PDF (A4 paysage)" }).click()]);
  expect(dl.suggestedFilename()).toMatch(/-gantt-selection\.pdf$/);
  await dl.saveAs("e2e/screens/gantt-wp-selection.pdf");
});
