import "./env";
/** Applique les migrations SQL versionnées (utilisé au démarrage du conteneur et par `pnpm db:deploy`). */
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

/** Attend que PostgreSQL accepte les connexions (premier démarrage du conteneur : initialisation de quelques secondes). */
async function waitForDatabase(timeoutMs = 60_000) {
  const until = Date.now() + timeoutMs;
  for (let attempt = 1; ; attempt++) {
    try {
      await pool.query("select 1");
      return;
    } catch (e) {
      const code = (e as { code?: string }).code;
      // Erreurs d'authentification ou de base inexistante : inutile d'attendre.
      if (code === "28P01" || code === "3D000" || code === "28000") throw e;
      if (Date.now() > until) throw e;
      if (attempt === 1) console.log("… attente de PostgreSQL");
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
}

waitForDatabase()
  .then(() => migrate(drizzle(pool), { migrationsFolder: new URL("../drizzle", import.meta.url).pathname }))
  .then(() => console.log("✔ Migrations appliquées"))
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
