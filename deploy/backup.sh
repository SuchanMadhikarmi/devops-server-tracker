#!/bin/sh
# Nightly backup of the data folder (Excel file, users, activity log, logo).
# Usage: backup.sh [DATA_DIR] [BACKUP_DIR]     Keeps 30 days.
# Cron example (every night at 02:30):  30 2 * * * /opt/devops-server-tracker/deploy/backup.sh
DATA=${1:-/var/lib/devops-tracker}; DEST=${2:-/var/backups/devops-tracker}; KEEP=30
mkdir -p "$DEST" || exit 1
tar czf "$DEST/tracker-$(date +%F).tar.gz" -C "$(dirname "$DATA")" "$(basename "$DATA")" || exit 1
find "$DEST" -name 'tracker-*.tar.gz' -mtime +$KEEP -delete
echo "Backup saved to $DEST/tracker-$(date +%F).tar.gz"
