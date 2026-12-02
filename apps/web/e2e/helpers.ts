import { expect, type Page } from "@playwright/test";

export const ADMIN = { email: process.env.E2E_EMAIL ?? "admin@dasolabs.be", password: process.env.E2E_PASSWORD ?? "DasoFlow2026" };

/** Connexion ; `expert` (par défaut) affiche tous les paramètres, sinon le mode simple. */
export async function login(page: Page, { expert = true }: { expert?: boolean } = {}) {
  await page.context().addCookies([{ name: "df_mode", value: expert ? "expert" : "simple", url: process.env.E2E_BASE_URL ?? "http://localhost:3100" }]);
  await page.goto("/login");
  await page.getByLabel("Adresse e-mail").fill(ADMIN.email);
  await page.getByLabel("Mot de passe").fill(ADMIN.password);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page).toHaveURL(/\/$/);
}

/** Crée un projet vide via l'API et renvoie son identifiant. */
export async function createProject(page: Page, code: string) {
  const res = await page.request.post("/api/projects", {
    data: { code, name: `Projet e2e ${code}`, startDate: "2027-03-01" },
    headers: { Origin: new URL(page.url()).origin },
  });
  expect(res.status()).toBe(201);
  return ((await res.json()) as { id: string }).id;
}

/** Ouvre une vue du projet de démonstration (indépendant du nombre de projets affichés à l'accueil). */
export async function openDemo(page: Page, view = "overview") {
  const list = (await (await page.request.get("/api/projects")).json()) as { projects: { id: string; name: string }[] };
  const demo = list.projects.find((p) => p.name === "Développement d'une cellule robotisée");
  expect(demo, "projet de démonstration introuvable").toBeTruthy();
  await page.goto(`/projects/${demo!.id}/${view}`);
}
