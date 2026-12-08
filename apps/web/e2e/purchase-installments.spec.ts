import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { createProject, login } from "./helpers";

const SHOTS = process.env.E2E_SHOTS;

test("achats : montant total de l'offre, tranches de facturation en %, dates de sortie", async ({ page }) => {
  await login(page, { expert: false });
  const origin = new URL(page.url()).origin;
  const pid = await createProject(page, `TRA-${Date.now().toString(36).toUpperCase()}`);
  const purchaseId = randomUUID();
  await page.request.post(`/api/projects/${pid}/ops`, {
    data: { clientId: "e2e", ops: [{ op: "purchase.create", purchase: { id: purchaseId, name: "Robot ABB IRB 1300", amount: 46500, date: "2027-03-01", supplier: "ABB", status: "ORDERED" } }] },
    headers: { Origin: origin },
  });
  await page.goto(`/projects/${pid}/purchases`);
  const row = page.locator(`[data-purchase-row="${purchaseId}"]`);
  await row.hover();
  await row.getByRole("button", { name: "Ouvrir la fiche" }).click();
  const panel = page.getByRole("complementary", { name: "Détail de l'achat" });
  const group = panel.getByRole("group", { name: "Tranches de facturation" });

  // Modèle 30 / 40 / 30 : montants calculés
  await group.getByRole("button", { name: "30 / 40 / 30" }).click();
  const amounts = group.locator("[data-installment-amount]");
  await expect(amounts).toHaveText(["13 950 €", "18 600 €", "13 950 €"]);
  await expect(group.locator("[data-installment-total]")).toContainText("100 % réparti");

  // Dates de sortie, tranche facturée
  await group.getByLabel("Date de sortie de la tranche 1").fill("2027-01-15");
  await group.getByLabel("Date de sortie de la tranche 2").fill("2027-04-10");
  await group.getByLabel("Date de sortie de la tranche 3").fill("2027-06-30");
  await group.getByRole("checkbox", { name: "Facturée" }).first().check();
  await expect(group.locator("[data-installment-total]")).toContainText("facturé : 13 950 €");

  // Modifier un pourcentage : le reste apparaît ; dépasser 100 % est ramené au maximum
  const pct2 = group.getByLabel("Pourcentage de la tranche 2");
  await pct2.fill("20");
  await pct2.press("Enter");
  await expect(amounts.nth(1)).toHaveText("9 300 €");
  await expect(group.locator("[data-installment-total]")).toContainText("Reste à répartir : 20 %");
  await pct2.fill("90");
  await pct2.press("Enter");
  await expect(page.getByText(/Ramené à 40 %/)).toBeVisible();
  await expect(amounts.nth(1)).toHaveText("18 600 €");

  // Changer le montant total : les tranches suivent
  const total = panel.getByLabel(/Montant total HT/);
  await total.fill("50000");
  await total.press("Enter");
  await expect(amounts).toHaveText(["15 000 €", "20 000 €", "15 000 €"]);
  if (SHOTS) await panel.screenshot({ path: `${SHOTS}/purchase-installments.png` });

  // Tableau : indicateur de tranches ; trésorerie par date de sortie (enregistré côté serveur)
  await expect(row.getByRole("button", { name: "3 tranches de facturation" })).toHaveText("1/3 tranches");
  await expect
    .poll(async () => ((await (await page.request.get(`/api/projects/${pid}`)).json()) as { snapshot: { purchases: { installments: { date: string; percent: number }[] }[] } }).snapshot.purchases[0]!.installments.map((i) => `${i.date}:${i.percent}`).join(","))
    .toBe("2027-01-15:30,2027-04-10:40,2027-06-30:30");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/purchases-table.png`, fullPage: true });

  const gripperId = randomUUID();
  // Dépenses par mois : un clic sur avril filtre la liste sur les achats qui sortent ce mois-là
  await page.request.post(`/api/projects/${pid}/ops`, {
    data: { clientId: "e2e", ops: [{ op: "purchase.create", purchase: { id: gripperId, name: "Préhenseur", amount: 6900, date: "2027-05-10", supplier: "Schunk" } }] },
    headers: { Origin: origin },
  });
  const rows = page.locator("[data-purchase-row]");
  await expect(rows).toHaveCount(2);
  await panel.getByRole("button", { name: "Fermer (Échap)" }).or(panel.locator('button[title="Fermer (Échap)"]')).first().click();
  await page.locator('[data-month="2027-04"]').click();
  await expect(page.locator("[data-month-filter]")).toContainText(/avr/i);
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toHaveAttribute("data-purchase-row", purchaseId);
  await expect(page.locator("[data-month-total]")).toHaveText("20 000 €");
  await expect(rows.first().locator("[data-month-part]")).toHaveText("ce mois : 20 000 €");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/purchases-month-filter.png`, fullPage: true });
  await page.locator('[data-month="2027-05"]').click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toHaveAttribute("data-purchase-row", gripperId);
  await page.locator('[data-month="2027-05"]').click();
  await expect(page.locator("[data-month-filter]")).toHaveCount(0);
  await expect(rows).toHaveCount(2);

  // Annuler la commande du robot : exclue des totaux, sauf la tranche déjà facturée (15 000 €)
  const totalKpi = page.getByText("Total des achats saisis").locator("..");
  await expect(totalKpi).toContainText("56 900 €");
  await rows.first().hover();
  await rows.first().getByRole("button", { name: "Ouvrir la fiche" }).click();
  await panel.getByRole("radio", { name: "Annulé" }).click();
  await expect(panel.locator("[data-cancelled-note]")).toContainText("sauf les tranches déjà facturées (15 000 €)");
  await expect(page.locator(`[data-purchase-row="${purchaseId}"]`)).toHaveAttribute("data-cancelled", "true");
  await expect(totalKpi).toContainText("21 900 €");
  await expect(totalKpi).toContainText("1 annulé (35 000 €) non compté");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/purchase-cancelled.png` });
  // Rétablir
  await panel.getByRole("radio", { name: "Commandé" }).click();
  await expect(totalKpi).toContainText("56 900 €");
  await panel.getByRole("radio", { name: "Annulé" }).click();

  // Export Excel : feuille « Tranches »
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: /Excel/ }).click()]);
  expect(dl.suggestedFilename()).toMatch(/achats\.xlsx$/);
  if (SHOTS) await dl.saveAs(`${SHOTS}/achats.xlsx`);
});
