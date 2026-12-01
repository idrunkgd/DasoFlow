#!/bin/sh
set -e
# Migrations versionnées appliquées à chaque démarrage (idempotent).
node /app/apps/web/dist/migrate.mjs
# Données initiales (organisation, calendrier belge, administrateur, projet de démonstration) si demandé.
if [ "${SEED_ON_START:-true}" = "true" ]; then
  node /app/apps/web/dist/seed.mjs
fi
exec "$@"
