#!/usr/bin/env bash
# sqlite-sidecar-guard.sh
#
# 背景 (2026-11-15 事故):
#   CloudBeaver 的 docker-compose 把多个生产 SQLite 库的 "边车文件"(-wal / -shm)当作
#   独立 bind 源逐个挂载。SQLite 在最后一个连接正常关闭时会删除 -wal / -shm;宿主重启后
#   这些 bind 源路径已不存在,而 Docker 的既定行为是"bind 源缺失时自动按目录创建"。
#   于是 dockerd 在 2026-11-15 12:30:54 自动创建了 /opt/beszel/data/data.db-shm 与
#   /opt/beszel/data/data.db-wal 两个目录 →
#     1) beszel-hub 再也建不出自己的 WAL 文件 → SQLite SQLITE_CANTOPEN(14)
#        "unable to open database file" → 容器每 60s 重启循环 → beszel 站点 502
#     2) cloudbeaver 自身启动失败 "not a directory: mount a directory onto a file" → Exited(127)
#
# 策略 (只处理 sidecar 边车文件,绝不碰主库 *.db):
#   - 路径已是普通文件   → 不动
#   - 路径是目录         → 空目录直接 rmdir;非空目录先隔离改名,再重建为普通文件
#   - 路径不存在         → 创建为普通文件(-wal 0 字节 / -shm 32KB 全零)
#     语义等价于 SQLite 自身在"最后一个连接关闭且已 checkpoint"后的空 WAL 状态
#
# 注意: 不守护主库 *.db。若主库文件缺失,让应用"响亮失败"(打不开库)优于
#       静默建一个空库(看起来正常但数据全丢)。
set -u

MANAGED=(
  "/opt/beszel/data/data.db-wal"
  "/opt/beszel/data/data.db-shm"
  "/root/.agent-nexus/nexus.db-wal"
  "/root/.agent-nexus/nexus.db-shm"
  "/opt/keyingtong/packages/server/data/keyingtong.sqlite-wal"
  "/opt/keyingtong/packages/server/data/keyingtong.sqlite-shm"
  "/opt/1panel/docker/compose/cliproxyapi/data/gate.db-wal"
  "/opt/1panel/docker/compose/cliproxyapi/data/gate.db-shm"
)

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

  [ -L "$p" ] && continue     # 软链不管
  [ -f "$p" ] && continue     # 已是普通文件,保持原样

  if [ -d "$p" ]; then
    if rmdir "$p" 2>/dev/null; then
      log "EMPTY_DIR_REMOVED $p"
    else
      q="${p}.broken-$(date +%Y%m%d%H%M%S)"
      if mv "$p" "$q" 2>/dev/null; then
        log "DIR_QUARANTINED $p -> $q"
      else
        log "DIR_UNHANDLED $p (非空且无法隔离,需人工处理)"
        continue
      fi
    fi
  fi

  if [ ! -e "$p" ]; then
    if dd if=/dev/zero of="$p" bs=32768 count=$(( size / 32768 )) 2>/dev/null; then
      chmod 644 "$p" 2>/dev/null || true
      chown root:root "$p" 2>/dev/null || true
      log "SIDECAR_CREATED $p ($size bytes)"
    else
      log "SIDECAR_CREATE_FAILED $p"
    fi
  fi
done

exit 0
