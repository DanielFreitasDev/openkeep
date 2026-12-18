#!/usr/bin/env bash
#
# deploy.sh -- installs a new OpenKeep build and restarts the service, with health check and rollback.
#
# Run by the self-hosted runner (the "deploy" job in .github/workflows/deploy-vps.yml) via sudo:
#   sudo /opt/openkeep/deploy.sh <build_dir>
# where <build_dir> contains: dist/ drizzle/ web-dist/ node_modules/
#
# IMPORTANT: runs as root; it must be owned by root and NOT writable by the runner user
# (otherwise the runner could rewrite what it executes as root). Rule in /etc/sudoers.d/openkeep-deploy.
set -euo pipefail

APP=/opt/openkeep
BAK=/opt/openkeep.bak
SVC=openkeep
HEALTH="http://127.0.0.1:54322/api/readyz"
PARTES=(dist drizzle web-dist node_modules)

log() { echo "[deploy] $*"; }

SRC="${1:-}"
[ -n "$SRC" ] || { log "ERROR: usage: $0 <build_dir>"; exit 2; }
for d in "${PARTES[@]}"; do
  [ -e "$SRC/$d" ] || { log "ERROR: incomplete build, missing '$d' in $SRC"; exit 2; }
done

aguardar_saude() {
  for i in $(seq 1 60); do
    if curl -fs --max-time 5 "$HEALTH" 2>/dev/null | grep -q '"status":"ok"'; then
      log "health check OK on attempt $i/60."; return 0
    fi
    sleep 2
  done
  return 1
}

# 1) Back up the current version (for rollback).
rm -rf "$BAK"; mkdir -p "$BAK"
for d in "${PARTES[@]}"; do [ -e "$APP/$d" ] && cp -a "$APP/$d" "$BAK/$d"; done
log "backup of the current version in $BAK"

# 2) Install the new build (copy to .new, then swap). The running process keeps the old
#    inodes open until the restart, so removing the directories now is safe.
for d in "${PARTES[@]}"; do rm -rf "$APP/$d.new"; cp -a "$SRC/$d" "$APP/$d.new"; done
for d in "${PARTES[@]}"; do rm -rf "$APP/$d"; mv "$APP/$d.new" "$APP/$d"; done
chown -R root:root "${PARTES[@]/#/$APP/}"
chmod -R go-w "${PARTES[@]/#/$APP/}"
log "new build installed in $APP"

# 3) Restart and validate (migrations run at boot).
systemctl restart "$SVC"
log "service restarted; waiting for $HEALTH ..."
if aguardar_saude; then
  log "deploy completed successfully."
  exit 0
fi

# 4) Failed: roll back, then re-verify.
log "ERROR: service did not become healthy; rolling back..."
for d in "${PARTES[@]}"; do
  [ -e "$BAK/$d" ] && { rm -rf "$APP/$d"; cp -a "$BAK/$d" "$APP/$d"; }
done
systemctl restart "$SVC"
if aguardar_saude; then
  log "rollback applied; previous version is healthy and live. Investigate: journalctl -u $SVC -n 100"
else
  log "ALERT: rollback applied but the service did NOT come back healthy -- manual intervention required! journalctl -u $SVC -n 200"
fi
exit 1
