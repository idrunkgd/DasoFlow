import { expect, test } from "@playwright/test";
import { createProject, login } from "./helpers";

test("export (Excel, CSV, XML, OPML, JSON) puis réimport MS Project XML", async ({ page }) => {
  await login(page);
  await page.goto("/projects");
  const href = await page.getByRole("link", { name: "Développement d'une cellule robotisée" }).getAttribute("href");
  const demo = href!.split("/")[2]!;
  for (const f of ["xlsx", "csv", "xml", "opml", "json"]) {
    const r = await page.request.get(`/api/projects/${demo}/export?format=${f}`);
    expect(r.status(), f).toBe(200);
    expect((await r.body()).length, f).toBeGreaterThan(500);
  }
  const xml = await (await page.request.get(`/api/projects/${demo}/export?format=xml`)).text();
  const target = await createProject(page, `IMP-${Date.now().toString(36).toUpperCase()}`);
  const res = await page.request.post(`/api/projects/${target}/import`, {
    headers: { Origin: new URL(page.url()).origin },
    multipart: { file: { name: "demo.xml", mimeType: "application/xml", buffer: Buffer.from(xml) } },
  });
  expect(res.status()).toBe(200);
  const d = (await res.json()) as { imported: number; links: number; snapshot: { projectFinish: string; tasks: { name: string }[] } };
  expect(d.imported).toBe(36);
  expect(d.links).toBe(36);
  const mpp = await page.request.post(`/api/projects/${target}/import`, {
    headers: { Origin: new URL(page.url()).origin },
    multipart: { file: { name: "plan.mpp", mimeType: "application/octet-stream", buffer: Buffer.from("x") } },
  });
  expect(mpp.status()).toBe(415);
});
