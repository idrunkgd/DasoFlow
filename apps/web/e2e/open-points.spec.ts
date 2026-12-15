import { expect, test } from "@playwright/test";
import { createProject, login } from "./helpers";

test("Points ouverts : onglet, création, clôture avec réponse, filtres et export Excel ; calendrier et documents masqués", async ({ page }) => {
  await login(page);
  const id = await createProject(page, `OPT-${Date.now().toString(36).toUpperCase()}`);
  await page.goto(`/projects/${id}/overview`);
  const tabs = page.locator("nav").filter({ hasText: "Kanban" }).first();
  await expect(tabs.getByRole("link", { name: "Points ouverts" })).toBeVisible();
  await expect(tabs.getByRole("link", { name: "Calendrier" })).toHaveCount(0);
  await expect(tabs.getByRole("link", { name: "Documents" })).toHaveCount(0);
  await tabs.getByRole("link", { name: "Points ouverts" }).click();
  await expect(page).toHaveURL(new RegExp(`/projects/${id}/points`));
  await expect(page.getByText("Aucun point ouvert pour ce projet.")).toBeVisible();

  // Question
  await page.getByRole("button", { name: "Nouveau point" }).click();
  const sheet = page.getByRole("complementary", { name: "Fiche du point" });
  await expect(sheet.getByText("PO-001")).toBeVisible();
  await sheet.getByLabel("Sujet").fill("Le client valide-t-il le protocole d'essais ?");
  await sheet.getByLabel("Soulevé par").fill("UCB – J. Martin");
  await sheet.getByLabel("Priorité").selectOption("HIGH");
  await sheet.getByLabel("Description").fill("Le protocole B ajoute un essai de vieillissement.");
  await sheet.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByText("PO-001 créé")).toBeVisible();
  // La description n'est pas affichée dans la liste, seulement au survol du sujet
  const row1 = page.locator('[data-point-row="PO-001"]');
  await expect(row1).not.toContainText("vieillissement");
  await row1.locator("[data-has-description]").hover();
  await expect(page.getByRole("tooltip")).toContainText("essai de vieillissement");
  await page.mouse.move(0, 0);

  // Action en retard
  await page.getByRole("button", { name: "Nouveau point" }).click();
  await sheet.getByRole("button", { name: "Action", exact: true }).click();
  await sheet.getByLabel("Sujet").fill("Envoyer les plans révisés");
  await sheet.getByLabel("Échéance").fill("2020-01-15");
  await sheet.getByLabel("Responsable du point").fill("Fournisseur ABC – M. Dupont");
  await sheet.getByRole("button", { name: "Enregistrer" }).click();
  const late = page.locator('[data-point-row="PO-002"]');
  await expect(late).toContainText("Action");
  await expect(late).toContainText("j de retard");
  await expect(late).toContainText("Fournisseur ABC – M. Dupont");
  // Filtre sur un responsable libre
  await page.getByLabel("Responsable", { exact: true }).selectOption({ label: "Fournisseur ABC – M. Dupont" });
  await expect(page.locator("[data-point-row]")).toHaveCount(1);
  await page.getByLabel("Responsable", { exact: true }).selectOption("");
  await expect(page.getByRole("button", { name: /En retard/ }).first()).toContainText("1");

  // Clôture : la réponse est demandée
  await page.locator('[data-point-row="PO-001"]').click();
  await sheet.getByRole("button", { name: "Clôturer" }).click();
  await expect(page.getByText("Saisissez la réponse ou la décision avant de clôturer")).toBeVisible();
  await sheet.getByLabel("Réponse").fill("Validé en réunion du 10/12, version B.");
  await sheet.getByRole("button", { name: "Clôturer" }).click();
  await expect(page.locator('[data-point-row="PO-001"]')).toHaveCount(0); // filtre « Actifs »
  await page.getByLabel("Statut", { exact: true }).selectOption("all");
  await expect(page.locator('[data-point-row="PO-001"]')).toContainText("Clôturé");
  await expect(page.locator('[data-point-row="PO-001"]')).toContainText("Validé en réunion");

  // Filtre par type
  await page.getByRole("group", { name: "Type" }).getByRole("button", { name: /Question/ }).click();
  await expect(page.locator("[data-point-row]")).toHaveCount(1);
  await page.screenshot({ path: "e2e/screens/open-points.png" });
  await page.getByRole("group", { name: "Type" }).getByRole("button", { name: /Tous/ }).click();

  // Export Excel
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Excel" }).click()]);
  expect(dl.suggestedFilename()).toMatch(/points-ouverts.*\.xlsx$/);

  // Export PDF (points affichés)
  const [pdf] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "PDF" }).click()]);
  expect(pdf.suggestedFilename()).toMatch(/points-ouverts.*\.pdf$/);
  await pdf.saveAs("e2e/screens/points-ouverts.pdf");

  // Persistant après rechargement
  await page.reload();
  await expect(page.locator('[data-point-row="PO-002"]')).toBeVisible();
  await page.locator('[data-point-row="PO-002"]').click();
  await page.screenshot({ path: "e2e/screens/open-points-sheet.png" });
});
