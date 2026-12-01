#!/usr/bin/env bash
# Restauration : ./scripts/restore.sh backups/dasoflow-YYYYMMDD-HHMMSS.dump [backups/uploads-….tar.gz]
# ATTENTION : remplace intégralement la base actuelle.
set -euo pipefail
cd "$(dirname "$0")/.."
DUMP="${1:?Fichier .dump requis}"
UPLOADS="${2:-}"
set -a; [ -f .env ] && . ./.env; set +a
read -r -p "Remplacer la base ${POSTGRES_DB:-dasoflow} par $DUMP ? (oui/non) " ok
[ "$ok" = "oui" ] || { echo "Annulé"; exit 1; }
docker compose stop app
docker compose exec -T db dropdb -U "${POSTGRES_USER:-dasoflow}" --if-exists "${POSTGRES_DB:-dasoflow}"
docker compose exec -T db createdb -U "${POSTGRES_USER:-dasoflow}" "${POSTGRES_DB:-dasoflow}"
docker compose exec -T db pg_restore -U "${POSTGRES_USER:-dasoflow}" -d "${POSTGRES_DB:-dasoflow}" --no-owner < "$DUMP"
if [ -n "$UPLOADS" ]; then
  docker compose start app
  docker compose exec -T app sh -c 'rm -rf /data/uploads/* && tar -xzf - -C /data' < "$UPLOADS"
fi
docker compose up -d app
echo "✔ Restauration terminée"
