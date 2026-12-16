import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { login, createProject } from "./helpers";

test("Achats : export PDF (budget, graphiques, liste filtrée)", async ({ page }) => {
  await login(page);
  const origin = new URL(page.url()).origin;
  const pid = await createProject(page, `PP${Date.now() % 100000}`);
  const lot = randomUUID();
  const ops: unknown[] = [
    { op: "task.create", task: { id: lot, parentId: null, order: 1, name: "WP14 - Fabrication", durationMin: 4800 } },
    { op: "purchase.create", purchase: { id: randomUUID(), taskId: lot, name: "Robot ABB IRB 1300 avec contrôleur OmniCore", amount: 46500, date: "2027-03-01", supplier: "ABB", reference: "OF-2027-118", status: "ORDERED",
      installments: [
        { id: randomUUID(), label: "Acompte", percent: 30, date: "2027-03-01", invoiced: true },
        { id: randomUUID(), label: "Livraison", percent: 70, date: "2027-05-15", invoiced: false },
      ] } },
    { op: "purchase.create", purchase: { id: randomUUID(), taskId: lot, name: "Préhenseur P&P", amount: 6900, date: "2027-05-10", supplier: "Schunk", status: "PLANNED", notes: "Offre à confirmer après la décision D04." } },
    { op: "purchase.create", purchase: { id: randomUUID(), taskId: null, name: "Licences AVEVA", amount: 12800, date: "2027-01-20", supplier: "AVEVA", status: "INVOICED" } },
    { op: "purchase.create", purchase: { id: randomUUID(), taskId: null, name: "Capteurs de rechange", amount: 2100, date: "2027-02-11", supplier: "IFM", status: "CANCELLED" } },
  ];
  expect((await page.request.post(`/api/projects/${pid}/ops`, { data: { clientId: "e2e", ops }, headers: { Origin: origin } })).ok()).toBeTruthy();
  await page.request.patch(`/api/projects/${pid}`, { data: { purchaseBudget: 60000 }, headers: { Origin: origin } });
  await page.goto(`/projects/${pid}/purchases`);
  await expect(page.locator("[data-purchase-row]")).toHaveCount(4);

  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "PDF" }).click()]);
  expect(dl.suggestedFilename()).toMatch(/achats-.*\.pdf$/);
  await dl.saveAs("e2e/screens/achats.pdf");
});
