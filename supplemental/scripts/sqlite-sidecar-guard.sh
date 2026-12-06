#!/usr/bin/env bash
# sqlite-sidecar-guard.sh
#
# Purpose:
#   Prevents Docker from auto-creating empty directories when external tools
#   bind-mount SQLite WAL/SHM sidecar files (-wal / -shm) individually after
#   a clean shutdown removes them, which otherwise causes SQLITE_CANTOPEN(14).
#
# Policy (touches sidecar files only; never creates or modifies main *.db files):
#   - Regular file -> keep untouched
#   - Directory    -> rmdir if empty; quarantine-rename if non-empty, then recreate file
#   - Missing      -> create regular file (-wal 0 bytes, -shm 32768 zero bytes)
#
# Configuration:
#   Pass paths as arguments or set SIDECAR_PATHS (space-separated).
#   Defaults to Beszel Hub's standard /opt/beszel/data/data.db-{wal,shm}.
set -u

if [ "$#" -gt 0 ]; then
  MANAGED=("$@")
elif [ -n "${SIDECAR_PATHS:-}" ]; then
  # shellcheck disable=SC2206
  MANAGED=(${SIDECAR_PATHS})
else
  MANAGED=(
    "/opt/beszel/data/data.db-wal"
    "/opt/beszel/data/data.db-shm"
  )
fi

log() {
  logger -t sqlite-sidecar-guard -- "$*" 2>/dev/null || true
  printf '%s %s\n' "$(date '+%F %T')" "$*"
}

for p in "${MANAGED[@]}"; do
  [ -n "$p" ] || continue

  case "$p" in
    *-wal) size=0 ;;
    *-shm) size=32768 ;;
    *) continue ;;
  esac

  [ -L "$p" ] && continue
  [ -f "$p" ] && continue

  if [ -d "$p" ]; then
    if rmdir "$p" 2>/dev/null; then
      log "EMPTY_DIR_REMOVED $p"
    else
      q="${p}.broken-$(date +%Y%m%d%H%M%S)"
      if mv "$p" "$q" 2>/dev/null; then
        log "DIR_QUARANTINED $p -> $q"
      else
        log "DIR_UNHANDLED $p"
        continue
      fi
    fi
  fi

  if [ ! -e "$p" ]; then
    if dd if=/dev/zero of="$p" bs=32768 count=$(( size / 32768 )) 2>/dev/null; then
      chmod 644 "$p" 2>/dev/null || true
      log "SIDECAR_CREATED $p ($size bytes)"
    else
      log "SIDECAR_CREATE_FAILED $p"
    fi
  fi
done

exit 0
