/**
 * Charge apps/web/.env pour les scripts lancés hors de Next.js (migrations, seed).
 * Doit être le PREMIER import : les variables doivent exister avant la création du pool PostgreSQL.
 * Sans effet si le fichier est absent (conteneur Docker : variables fournies par l'environnement).
 */
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const file = fileURLToPath(new URL("../.env", import.meta.url));
if (existsSync(file)) {
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
    if (!m || line.trimStart().startsWith("#")) continue;
    const value = m[2]!.replace(/^(['"])(.*)\1$/, "$2");
    if (process.env[m[1]!] === undefined) process.env[m[1]!] = value;
  }
}
