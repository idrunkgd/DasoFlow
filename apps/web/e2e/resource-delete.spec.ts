import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { createProject, login } from "./helpers";

test("suppression d'une ressource : aperçu des tâches touchées, retrait des affectations, recalcul", async ({ page }) => {
  await login(page, { expert: true });
  const origin = new URL(page.url()).origin;
  const name = `Ressource test ${Date.now().toString(36)}`;
  const created = await page.request.post("/api/resources", { data: { name, type: "WORK" }, headers: { Origin: origin } });
  expect(created.ok()).toBeTruthy();
  const { id: resourceId } = (await created.json()) as { id: string };

  // Un projet avec une tâche affectée à cette ressource
  const projectId = await createProject(page, `RDEL-${Date.now().toString(36).toUpperCase()}`);
  const taskId = randomUUID();
  const ops = await page.request.post(`/api/projects/${projectId}/ops`, {
    data: {
      clientId: "e2e",
      ops: [
        { op: "task.create", task: { id: taskId, parentId: null, order: 1, name: "Tâche affectée", durationMin: 2400 } },
        { op: "assign.set", taskId, resourceId, units: 1 },
      ],
    },
    headers: { Origin: origin },
  });
  expect(ops.ok()).toBeTruthy();

  await page.goto("/resources");
  await page.getByText(name, { exact: true }).click();
  await page.getByRole("button", { name: "Supprimer", exact: true }).click();
  const confirm = page.getByRole("alertdialog", { name: "Confirmer la suppression" });
  await expect(confirm).toContainText("1 tâche");
  await expect(confirm).toContainText("RDEL-");
  await page.screenshot({ path: "e2e/screens/resource-delete.png" });
  await confirm.getByRole("button", { name: "Supprimer définitivement" }).click();
  await expect(page.getByText(name, { exact: true })).toHaveCount(0);

  // L'affectation a disparu du projet, la tâche reste
  const snap = (await (await page.request.get(`/api/projects/${projectId}`)).json()) as { snapshot?: { assignments: unknown[]; tasks: { name: string }[] }; assignments?: unknown[]; tasks?: { name: string }[] };
  const s = snap.snapshot ?? (snap as { assignments: unknown[]; tasks: { name: string }[] });
  expect(s.assignments).toHaveLength(0);
  expect(s.tasks.map((t) => t.name)).toContain("Tâche affectée");
});
