import { test } from "@playwright/test";
import { login } from "./helpers";
test("captures visuelles (thème sombre)", async ({ page, context }) => {
  await login(page);
  await context.addCookies([{ name: "df_theme", value: "dark", url: new URL(page.url()).origin }]);
  await page.goto("/projects");
  await page.getByRole("link", { name: "Développement d'une cellule robotisée" }).click();
  await page.getByRole("link", { name: "Gantt" }).click();
  await page.waitForTimeout(800);
  await page.screenshot({ path: "e2e/screens/gantt-dark.png" });
  await page.getByRole("link", { name: "Kanban" }).click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: "e2e/screens/kanban-dark.png" });
  await page.getByRole("link", { name: "Mind Map" }).click();
  await page.getByRole("button", { name: /Brainstorming/ }).click();
  await page.waitForTimeout(900);
  await page.screenshot({ path: "e2e/screens/mindmap-dark-projet.png" });
});
