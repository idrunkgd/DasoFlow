import { expect, test } from "@playwright/test";
import { createProject, login } from "./helpers";

test("Mind Map : glisser une branche sur une autre tâche change son parent (et le WBS du Gantt)", async ({ page }) => {
  await login(page);
  const pid = await createProject(page, `DND-${Date.now().toString(36).toUpperCase()}`);
  const headers = { Origin: new URL(page.url()).origin };
  const id = () => crypto.randomUUID();
  const [a, b, c] = [id(), id(), id()];
  const res = await page.request.post(`/api/projects/${pid}/ops`, {
    headers,
    data: {
      clientId: "e2e",
      ops: [
        { op: "task.create", task: { id: a, parentId: null, order: 1, name: "Lot A" } },
        { op: "task.create", task: { id: b, parentId: null, order: 2, name: "Lot B" } },
        { op: "task.create", task: { id: c, parentId: a, order: 1, name: "Branche mobile" } },
      ],
    },
  });
  expect(res.status()).toBe(200);
  await page.goto(`/projects/${pid}/mindmap`);
  await expect(page.locator(".react-flow__minimap-node").first()).toBeAttached();
  const src = page.locator('[data-node-id]').filter({ hasText: "Branche mobile" });
  const dst = page.locator('[data-node-id]').filter({ hasText: "Lot B" });
  await expect(src).toBeVisible();
  await page.waitForTimeout(400);
  const sb = (await src.boundingBox())!;
  const db = (await dst.boundingBox())!;
  await page.mouse.move(sb.x + sb.width / 2, sb.y + sb.height / 2);
  await page.mouse.down();
  await page.mouse.move(sb.x + sb.width / 2 + 10, sb.y + sb.height / 2 + 10, { steps: 4 });
  await page.mouse.move(db.x + db.width / 2, db.y + db.height / 2, { steps: 12 });
  await page.mouse.up();
  await page.getByRole("link", { name: "Gantt" }).click();
  const row = page.getByRole("grid", { name: "Tableau des tâches" }).getByRole("row").filter({ hasText: "Branche mobile" });
  await expect(row.getByText("2.1", { exact: true })).toBeVisible();
});
