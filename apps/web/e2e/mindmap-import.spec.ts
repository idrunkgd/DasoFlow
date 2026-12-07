import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { createProject, login } from "./helpers";

test("Mind Map : coller une liste et importer un fichier sous une tâche existante", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await login(page, { expert: false });
  const id = await createProject(page, `MMI-${Date.now().toString(36).toUpperCase()}`);
  const origin = new URL(page.url()).origin;
  const lot = randomUUID();
  const other = randomUUID();
  await page.request.post(`/api/projects/${id}/ops`, {
    data: {
      clientId: "e2e",
      ops: [
        { op: "task.create", task: { id: lot, parentId: null, order: 1, name: "Lot existant" } },
        { op: "task.create", task: { id: randomUUID(), parentId: lot, order: 1, name: "Tâche déjà là" } },
        { op: "task.create", task: { id: other, parentId: null, order: 2, name: "Autre lot" } },
      ],
    },
    headers: { Origin: origin },
  });
  await page.goto(`/projects/${id}/mindmap`);
  const node = (name: string) => page.locator("[data-node-id]").filter({ hasText: new RegExp(`^${name}`) });
  await node("Lot existant").click();

  // Copie « façon Excel » : colonnes = niveaux, cellule suivante = durée
  await page.evaluate(() => navigator.clipboard.writeText("Étude\t\n\tAnalyse\t5\n\tPlans\t3\nFabrication\t10"));
  await page.keyboard.press("Control+v");
  await expect(page.getByText(/4 tâches ajoutées sous « Lot existant »/)).toBeVisible();
  await expect(node("Analyse")).toBeVisible();
  await page.screenshot({ path: "e2e/screens/mindmap-paste.png" });

  // Vérification de la structure via le modèle
  let snap = (await (await page.request.get(`/api/projects/${id}`)).json()).snapshot as { tasks: { id: string; name: string; parentId: string | null; wbs: string; durationMin: number }[] };
  await expect
    .poll(async () => {
      snap = (await (await page.request.get(`/api/projects/${id}`)).json()).snapshot;
      return snap.tasks.length;
    })
    .toBe(7);
  const by = new Map(snap.tasks.map((t) => [t.name, t]));
  expect(by.get("Étude")!.parentId).toBe(lot);
  expect(by.get("Étude")!.wbs).toBe("1.2");
  expect(by.get("Analyse")!.parentId).toBe(by.get("Étude")!.id);
  expect(by.get("Analyse")!.durationMin).toBe(5 * 480);
  expect(by.get("Fabrication")!.parentId).toBe(lot);

  // Ctrl+Z annule le collage
  await page.keyboard.press("Control+z");
  await expect(node("Analyse")).toHaveCount(0);

  // Import d'un fichier Excel sous « Autre lot »
  await node("Autre lot").click();
  await page.getByTestId("mm-import-file").setInputFiles("e2e/fixtures/modele-import.xlsx");
  await expect(page.getByText(/11 tâches importées sous « Autre lot »/)).toBeVisible();
  snap = (await (await page.request.get(`/api/projects/${id}`)).json()).snapshot;
  const etudes = snap.tasks.find((t) => t.name === "Études")!;
  expect(etudes.parentId).toBe(other);
  expect(etudes.wbs).toBe("2.1");
  expect(snap.tasks.find((t) => t.name === "Analyse fonctionnelle")!.parentId).toBe(etudes.id);
});

test("Mind Map : Ctrl+C / Ctrl+V d'une branche vers une autre tâche (et texte dans le presse-papiers)", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await login(page, { expert: false });
  const id = await createProject(page, `MMC-${Date.now().toString(36).toUpperCase()}`);
  const origin = new URL(page.url()).origin;
  const lot = randomUUID();
  await page.request.post(`/api/projects/${id}/ops`, {
    data: {
      clientId: "e2e",
      ops: [
        { op: "task.create", task: { id: lot, parentId: null, order: 1, name: "Lot A" } },
        { op: "task.create", task: { id: randomUUID(), parentId: lot, order: 1, name: "Sous-tâche A1", durationMin: 2400 } },
        { op: "task.create", task: { id: randomUUID(), parentId: null, order: 2, name: "Lot B" } },
      ],
    },
    headers: { Origin: origin },
  });
  await page.goto(`/projects/${id}/mindmap`);
  const node = (name: string) => page.locator("[data-node-id]").filter({ hasText: new RegExp(`^${name}`) });

  await node("Lot A").click();
  await page.keyboard.press("Control+c");
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe("Lot A\n\tSous-tâche A1");

  await node("Lot B").click();
  await page.keyboard.press("Control+v");
  await expect(node("Lot A")).toHaveCount(2);
  await expect(node("Sous-tâche A1")).toHaveCount(2);
  // La copie conserve les données (durée 5 j), pas seulement les noms
  await expect
    .poll(async () => ((await (await page.request.get(`/api/projects/${id}`)).json()).snapshot.tasks as unknown[]).length)
    .toBe(5);
  const s2 = (await (await page.request.get(`/api/projects/${id}`)).json()).snapshot as { tasks: { id: string; name: string; parentId: string | null; durationMin: number }[] };
  const lotB = s2.tasks.find((t) => t.name === "Lot B")!;
  const copy = s2.tasks.find((t) => t.name === "Lot A" && t.parentId === lotB.id)!;
  expect(copy).toBeTruthy();
  expect(s2.tasks.find((t) => t.name === "Sous-tâche A1" && t.parentId === copy.id)!.durationMin).toBe(2400);

  // Le clavier reste actif dans le Mind Map après le collage
  await node("Lot B").click();
  await page.keyboard.press("Tab");
  await page.keyboard.type("Nouvelle");
  await page.keyboard.press("Enter");
  await expect(node("Nouvelle")).toBeVisible();
});

test("Mind Map : après un collage, un clic désélectionne ; la sélection au rectangle fonctionne", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await login(page, { expert: false });
  const id = await createProject(page, `SEL-${Date.now().toString(36).toUpperCase()}`);
  await page.request.post(`/api/projects/${id}/ops`, {
    data: { clientId: "e2e", ops: [{ op: "task.create", task: { id: randomUUID(), parentId: null, order: 1, name: "Lot A" } }, { op: "task.create", task: { id: randomUUID(), parentId: null, order: 2, name: "Lot B" } }] },
    headers: { Origin: new URL(page.url()).origin },
  });
  await page.goto(`/projects/${id}/mindmap`);
  const node = (name: string) => page.locator("[data-node-id]").filter({ hasText: new RegExp(`^${name}`) });
  const selected = page.locator(".react-flow__node.selected");
  await node("Lot A").click();
  await page.evaluate(() => navigator.clipboard.writeText("Un\nDeux\nTrois"));
  await page.keyboard.press("Control+v");
  await expect(selected).toHaveCount(3);
  await node("Lot B").click();
  await expect(selected).toHaveCount(1);
  await page.mouse.click(300, 700);
  await expect(selected).toHaveCount(0);

  // Glisser le fond déplace la carte (pas de sélection)
  const before = (await node("Lot A").boundingBox())!;
  await page.mouse.move(300, 650);
  await page.mouse.down();
  await page.mouse.move(420, 600, { steps: 8 });
  await page.mouse.up();
  const after = (await node("Lot A").boundingBox())!;
  expect(Math.round(after.x - before.x)).toBe(120);
  await expect(selected).toHaveCount(0);

  // Espace maintenu + glisser : rectangle de sélection autour des deux lots
  const a = (await node("Lot A").boundingBox())!;
  const b = (await node("Lot B").boundingBox())!;
  await page.keyboard.down("Space");
  await page.mouse.move(Math.min(a.x, b.x) - 30, Math.min(a.y, b.y) - 30);
  await page.mouse.down();
  await page.mouse.move(Math.max(a.x + a.width, b.x + b.width) + 30, Math.max(a.y + a.height, b.y + b.height) + 30, { steps: 10 });
  await page.mouse.up();
  await page.keyboard.up("Space");
  await expect(selected).toHaveCount(2);
  await page.mouse.click(300, 700);
  await expect(selected).toHaveCount(0);
});

test("Mind Map : le nom complet d'un nœud tronqué s'affiche au survol", async ({ page }) => {
  await login(page, { expert: false });
  const id = await createProject(page, `LNG-${Date.now().toString(36).toUpperCase()}`);
  const long = "Rédaction du dossier d'analyse fonctionnelle détaillée de la cellule robotisée avec le client";
  await page.request.post(`/api/projects/${id}/ops`, {
    data: { clientId: "e2e", ops: [{ op: "task.create", task: { id: randomUUID(), parentId: null, order: 1, name: long } }, { op: "task.create", task: { id: randomUUID(), parentId: null, order: 2, name: "Court" } }] },
    headers: { Origin: new URL(page.url()).origin },
  });
  await page.goto(`/projects/${id}/mindmap`);
  const n = page.locator("[data-node-id]").filter({ hasText: "Rédaction du dossier" });
  await n.locator("span.truncate").hover();
  await expect(page.getByRole("tooltip")).toHaveText(long);
  await page.screenshot({ path: "e2e/screens/mindmap-hover-label.png" });
  // Dézoomé : la bulle reste à taille lisible
  await page.mouse.move(5, 5);
  for (let i = 0; i < 4; i++) await page.getByTitle("Zoom arrière").click();
  await page.waitForTimeout(300);
  await n.locator("span.truncate").hover();
  await expect(page.getByRole("tooltip")).toHaveText(long);
  expect(await page.getByRole("tooltip").evaluate((e) => getComputedStyle(e).fontSize)).toBe("12.5px");
  await page.screenshot({ path: "e2e/screens/mindmap-hover-zoomed.png" });
  // Pas de bulle pour un nom entièrement visible
  await page.locator("[data-node-id]").filter({ hasText: /^Court/ }).locator("span.truncate").hover();
  await expect(page.getByRole("tooltip")).toHaveCount(0);
});
