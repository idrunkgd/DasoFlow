#!/usr/bin/env bash
# Sauvegarde complète : base PostgreSQL (format custom) + pièces jointes.
# Usage : ./scripts/backup.sh [dossier]   (défaut : ./backups) — à planifier via cron, ex. :
#   15 2 * * * cd /opt/dasoflow && ./scripts/backup.sh >> backups/backup.log 2>&1
set -euo pipefail
cd "$(dirname "$0")/.."
DEST="${1:-./backups}"
STAMP="$(date +%Y%m%d-%H%M%S)"
KEEP_DAYS="${KEEP_DAYS:-30}"
mkdir -p "$DEST"
set -a; [ -f .env ] && . ./.env; set +a
echo "▶ Sauvegarde base → $DEST/dasoflow-$STAMP.dump"
docker compose exec -T db pg_dump -U "${POSTGRES_USER:-dasoflow}" -d "${POSTGRES_DB:-dasoflow}" -Fc > "$DEST/dasoflow-$STAMP.dump"
echo "▶ Sauvegarde pièces jointes → $DEST/uploads-$STAMP.tar.gz"
docker compose exec -T app tar -czf - -C /data uploads > "$DEST/uploads-$STAMP.tar.gz"
find "$DEST" -name 'dasoflow-*.dump' -mtime +"$KEEP_DAYS" -delete
find "$DEST" -name 'uploads-*.tar.gz' -mtime +"$KEEP_DAYS" -delete
echo "✔ Sauvegarde terminée"
