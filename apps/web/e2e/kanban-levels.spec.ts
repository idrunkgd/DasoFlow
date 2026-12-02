import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { createProject, login } from "./helpers";

test("Kanban : n'afficher que les tâches (WP › Livrable › Tâche), jalons masquables, colonnes par livrable", async ({ page }) => {
  await login(page, { expert: false });
  const id = await createProject(page, `KBN-${Date.now().toString(36).toUpperCase()}`);
  const [wp, l1, l2] = [randomUUID(), randomUUID(), randomUUID()];
  const t = (name: string, parentId: string | null, order: number, extra: Record<string, unknown> = {}) => ({ op: "task.create", task: { id: extra.id ?? randomUUID(), parentId, order, name, ...extra } });
  await page.request.post(`/api/projects/${id}/ops`, {
    data: {
      clientId: "e2e",
      ops: [
        t("WP1 Mécanique", null, 1, { id: wp }),
        t("Livrable plans", wp, 1, { id: l1 }),
        t("Dessiner le bâti", l1, 1),
        t("Vérifier la nomenclature", l1, 2),
        t("Livrable vide", wp, 2, { id: l2 }),
        t("Revue de conception", wp, 3, { isMilestone: true, durationMin: 0 }),
      ],
    },
    headers: { Origin: new URL(page.url()).origin },
  });
  await page.goto(`/projects/${id}/kanban`);
  const card = (name: string) => page.locator(".panel").filter({ hasText: name });

  // Par défaut : tous les éléments finaux (le livrable vide et le jalon apparaissent)
  await expect(page.getByText("4 cartes")).toBeVisible();
  await expect(card("Livrable vide")).toHaveCount(1);

  // Niveau 3 uniquement : seulement les tâches, avec leur fil d'Ariane
  await page.getByLabel("Cartes affichées").selectOption("3");
  await expect(page.getByText("2 cartes")).toBeVisible();
  await expect(card("Livrable vide")).toHaveCount(0);
  await expect(card("Revue de conception")).toHaveCount(0);
  await expect(card("Dessiner le bâti")).toContainText("WP1 Mécanique");
  await expect(card("Dessiner le bâti")).toContainText("Livrable plans");

  // Tâches finales sans les jalons
  await page.getByLabel("Cartes affichées").selectOption("leaves");
  await page.getByRole("button", { name: "Jalons" }).click();
  await expect(page.getByText("3 cartes")).toBeVisible();
  await expect(card("Revue de conception")).toHaveCount(0);

  // Colonnes par niveau supérieur (livrable)
  await page.getByLabel("Cartes affichées").selectOption("3");
  await page.getByRole("button", { name: "Niveau supérieur" }).click();
  await expect(page.getByText("1.1 Livrable plans")).toBeVisible();
  await expect(page.getByRole("button", { name: "Niveau supérieur" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Jalons" })).toHaveAttribute("aria-pressed", "false");
  await page.screenshot({ path: "e2e/screens/kanban-levels.png" });

  // Choix mémorisés pour ce projet
  await page.reload();
  await expect(page.getByLabel("Cartes affichées")).toHaveValue("3");
  await expect(page.getByRole("button", { name: "Niveau supérieur" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("2 cartes")).toBeVisible();
});
