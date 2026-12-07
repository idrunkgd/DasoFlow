import { expect, test } from "@playwright/test";
import { login } from "./helpers";

test("Administration : modifier l'e-mail et le mot de passe d'un compte", async ({ page, browser }) => {
  await login(page);
  const origin = new URL(page.url()).origin;
  const tag = Date.now().toString(36);
  const email = `marc.${tag}@exemple.be`;
  const res = await page.request.post("/api/admin/users", { data: { email, name: `Marc ${tag}`, role: "PM", password: "Initial2026x" }, headers: { Origin: origin } });
  expect(res.status()).toBe(201);
  await page.goto("/admin");
  await page.getByRole("button", { name: `Modifier le compte de Marc ${tag}` }).click();
  const dlg = page.getByRole("dialog", { name: "Modifier le compte" });
  const newEmail = `marc.dupont.${tag}@exemple.be`;
  await dlg.getByLabel("E-mail").fill(newEmail);
  await dlg.getByLabel("Nouveau mot de passe").fill("court");
  await dlg.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByText(/10 caractères/).first()).toBeVisible();
  await dlg.getByRole("button", { name: "Générer" }).click();
  const pw = await dlg.getByLabel("Nouveau mot de passe").inputValue();
  expect(pw).toMatch(/^(?=.*[A-Za-z])(?=.*\d).{12}$/);
  await dlg.getByRole("button", { name: "Enregistrer" }).click();
  await expect(dlg).toHaveCount(0);
  await expect(page.getByRole("cell", { name: newEmail })).toBeVisible();

  // Adresse déjà utilisée par un autre compte → refus
  await page.getByRole("button", { name: `Modifier le compte de Marc ${tag}` }).click();
  await dlg.getByLabel("E-mail").fill("admin@dasolabs.be");
  await dlg.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByText("Cette adresse est déjà utilisée par un autre compte")).toBeVisible();
  await dlg.getByRole("button", { name: "Annuler" }).click();

  // Connexion avec les nouveaux identifiants ; l'ancienne adresse ne fonctionne plus
  const ctx = await browser.newContext();
  const p2 = await ctx.newPage();
  await p2.goto("/login");
  await p2.getByLabel("Adresse e-mail").fill(email);
  await p2.getByLabel("Mot de passe").fill("Initial2026x");
  await p2.getByRole("button", { name: "Se connecter" }).click();
  await expect(p2.getByText("Adresse e-mail ou mot de passe incorrect")).toBeVisible();
  await p2.getByLabel("Adresse e-mail").fill(newEmail);
  await p2.getByLabel("Mot de passe").fill(pw);
  await p2.getByRole("button", { name: "Se connecter" }).click();
  await expect(p2).toHaveURL(/\/$/);
  await ctx.close();
});
