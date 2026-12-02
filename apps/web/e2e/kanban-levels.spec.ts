import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { createProject, login } from "./helpers";

test("Kanban : par défaut les tâches (niveau 3) même si un livrable est vide ; autres niveaux ; structure renommable", async ({ page }) => {
  await login(page, { expert: false });
  const id = await createProject(page, `KBN-${Date.now().toString(36).toUpperCase()}`);
  const [wp, l1, l2, t1] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  const t = (name: string, parentId: string | null, order: number, extra: Record<string, unknown> = {}) => ({ op: "task.create", task: { id: extra.id ?? randomUUID(), parentId, order, name, ...extra } });
  await page.request.post(`/api/projects/${id}/ops`, {
    data: {
      clientId: "e2e",
      ops: [
        t("WP1 Mécanique", null, 1, { id: wp }),
        t("WP2 Vide", null, 2),
        t("Livrable plans", wp, 1, { id: l1 }),
        t("Dessiner le bâti", l1, 1, { id: t1 }),
        t("Coter les plans", t1, 1),
        t("Vérifier la nomenclature", l1, 2),
        t("Livrable vide", wp, 2, { id: l2 }),
        t("Revue de conception", wp, 3, { isMilestone: true, durationMin: 0 }),
      ],
    },
    headers: { Origin: new URL(page.url()).origin },
  });
  await page.goto(`/projects/${id}/kanban`);
  const card = (name: string) => page.locator(".panel").filter({ hasText: name });
  const select = page.getByLabel("Cartes affichées");

  // Par défaut : tâches et sous-tâches (la tâche « Dessiner le bâti » est remplacée par sa sous-tâche)
  await expect(select.locator("option:checked")).toHaveText("Tâches et sous-tâches");
  await expect(page.getByText("2 cartes")).toBeVisible();
  await expect(card("Coter les plans")).toHaveCount(1);
  await expect(card("Vérifier la nomenclature")).toHaveCount(1);
  await expect(card("Livrable vide")).toHaveCount(0);
  await expect(card("WP2 Vide")).toHaveCount(0);
  await expect(card("Coter les plans")).toContainText("Livrable plans");

  // Livrables uniquement
  await select.selectOption("2");
  await expect(page.getByText("3 cartes")).toBeVisible();
  await expect(card("Livrable vide")).toHaveCount(1);
  await page.getByRole("button", { name: "Jalons" }).click();
  await expect(page.getByText("2 cartes")).toBeVisible();

  // Ancien comportement disponible : tous les éléments finaux
  await select.selectOption("leaves");
  await expect(card("WP2 Vide")).toHaveCount(1);

  // Colonnes par niveau supérieur
  await select.selectOption("tasks");
  await page.getByRole("button", { name: "Niveau supérieur" }).click();
  await expect(page.getByText("1.1 Livrable plans")).toBeVisible();
  await expect(page.getByRole("button", { name: "Niveau supérieur" })).toHaveAttribute("aria-pressed", "true");
  await page.waitForTimeout(250);
  await page.screenshot({ path: "e2e/screens/kanban-levels.png" });

  // Choix mémorisés pour ce projet
  await page.reload();
  await expect(page.getByRole("button", { name: "Niveau supérieur" })).toHaveAttribute("aria-pressed", "true");

  // Structure renommée dans les paramètres
  await page.goto(`/projects/${id}/settings`);
  await page.getByLabel("Nom du niveau 3").fill("Activité");
  await page.getByRole("group", { name: "Noms des niveaux" }).getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByText("Paramètres enregistrés")).toBeVisible();
  await page.goto(`/projects/${id}/kanban`);
  await expect(page.getByLabel("Cartes affichées").locator("option:checked")).toHaveText("Activités et sous-tâches");

  // Le type apparaît dans la fiche
  await card("Vérifier la nomenclature").click();
  await expect(page.getByRole("complementary", { name: "Détail de la tâche" }).getByText("Activité", { exact: true })).toBeVisible();
});

test("Kanban : projet sans tâches (WP et livrables seulement) → message d'aide, pas de livrables affichés", async ({ page }) => {
  await login(page, { expert: false });
  const id = await createProject(page, `KB0-${Date.now().toString(36).toUpperCase()}`);
  const wp = randomUUID();
  await page.request.post(`/api/projects/${id}/ops`, {
    data: { clientId: "e2e", ops: [{ op: "task.create", task: { id: wp, parentId: null, order: 1, name: "WP03 - Ingénierie" } }, { op: "task.create", task: { id: randomUUID(), parentId: wp, order: 1, name: "WP03-L01 - Analyse" } }] },
    headers: { Origin: new URL(page.url()).origin },
  });
  await page.goto(`/projects/${id}/kanban`);
  await expect(page.getByRole("status")).toContainText("Aucune tâche (niveau 3)");
  await expect(page.getByText("0 cartes")).toBeVisible();
  await page.getByRole("button", { name: "Afficher les livrables" }).click();
  await expect(page.locator(".panel").filter({ hasText: "WP03-L01 - Analyse" })).toHaveCount(1);
});
