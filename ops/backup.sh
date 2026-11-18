#!/usr/bin/env bash
# Copies data/homefinder.db to backups/ (keeps 30). Point BACKUP_CMD at gsutil/aws/rclone to also copy off-machine.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p backups
stamp=$(date +%Y%m%d-%H%M)
node -e "const {DatabaseSync}=require('node:sqlite');const d=new DatabaseSync('data/homefinder.db');d.exec(\"VACUUM INTO 'backups/homefinder-$stamp.db'\")"
ls -1t backups/homefinder-*.db | tail -n +31 | xargs -r rm -f
if [ -n "${BACKUP_CMD:-}" ]; then eval "$BACKUP_CMD backups/homefinder-$stamp.db"; fi
echo "backup ok $stamp"
