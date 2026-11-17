# Changelog

All notable changes to this fork are documented here. Upstream release history is preserved in [supplemental/CHANGELOG.md](supplemental/CHANGELOG.md).

## [Unreleased]

### Documentation & Governance
- **全仓文档无损瘦身与开源脱敏 (2026-11-18)**: 对齐 `v0.21.4` 版本事实，精简 `AGENTS.md`、`readme.md` 与 `CHANGELOG.md`，补齐 `go:embed` 构建前置门禁与上游 `henrygd/beszel` 溯源边界，清除历史运维日志中的私有路径与内网地址。

### Bug Fixes & Ops Hardening
- **SQLite WAL/SHM 边车目录陷阱修复与守卫 (`supplemental/scripts/`, `v0.21.4`)**:
  - **症状与根因**: 宿主机重启后 `beszel-hub` 干净退出删空 `data.db-wal`/`-shm`，同机数据库工具对边车做独立单文件 bind-mount 时被 Docker daemon 自动创建为同名空目录，触发 `SQLITE_CANTOPEN (14)` 无限重启。
  - **修复与验证**: 清理空目录恢复 WAL 读写，新增 `sqlite-sidecar-guard`（`docker.service` 前置启动 + 每 2 分钟巡检修复 8 处边车普通文件属性），`PRAGMA integrity_check = ok`。
- **Gitea Actions 定时维护工作流兼容 (`.github/workflows/inactivity-actions.yml`)**: 为依赖 GitHub 专有 `/rate_limit` API 的 `lock-inactive` / `close-stale` 作业增加 `github.server_url == 'https://github.com'` 门禁与 `continue-on-error: true`，消除镜像仓定时任务 404 报错。
- **CI `govulncheck` 安全门禁修复 (`go.mod`)**: 升级 `golang.org/x/net` 至 `v0.62.0` 修复邮件 HTML 解析链路关联的 `GO-2026-6860` / `GO-2026-6866` 漏洞，`govulncheck ./...` 零受影响漏洞通过。
- **滞后样本下时序图表曲线被整条裁空修复 (`internal/site/src/lib/chart-axis.ts`)**:
  - **症状与根因**: `createXAxisData()` 原将 X 轴右界写死为 `Date.now() + 500`，当上报延迟或客户端时钟偏差超出窗口长度时，曲线全部落入绘图区左侧负坐标被裁空（仅剩坐标轴与刻度）。
  - **修复与验证**: 新增 `xAxisDomain(lastCreated, getOffset)` 将 X 轴锚定到最新样本时间戳并用 `cachedAxisFits()` 校验窗口缓存；新增 `chart-axis.test.ts` 6 项单测与 2 小时偏移回归全绿。
- **PocketBase `/_/` 后台路由双重 Gzip 修复 (`internal/hub/`)**: `newGzipMiddleware` 对自带 `apis.Gzip()` 的 `/_/` 路径直接放行，消除二次压缩导致的后台 HTML 损坏，新增 `TestGzipMiddleware` 单测。

### Upstream Backend Sync (`0.21.2 -> 0.21.4`)
- 同步上游 `henrygd/beszel` 后端改进：内存与交换分区字节级采集（`MemBytes`/`SwapBytes` 兼容旧 GB 字段）、8 维 `CpuBreakdown`（新增 `irq`/`softirq`/`nice`）、CPU 物理插槽数 `sockets` 迁移、`CONTAINER_NAME_LABEL` 标签模板、HTTPS 证书每小时复查、跟随 `i18n.locale` 的数字格式化及 Go 依赖升级。

## [0.21.2] - 2026-10-23

- **GHCR 镜像与发布流水线 (`.github/workflows/docker-images.yml`, `.goreleaser.yml`)**: 支持标签触发多架构 Hub/Agent 镜像发布至 `ghcr.io/xiaoran7/beszel` 并恢复官方渐变 `"B"` 品牌矢量图标（`BeszelIcon`）。
- **前端防陈旧缓存与静默版本轮询 (`internal/hub/server_production.go`, `internal/site/`)**: Hub 对 HTML 响应强制下发 `Cache-Control: no-cache`（静态哈希资源保持 30 天长缓存），前端基于入口脚本哈希与 `HUB_VERSION` 每 5 分钟双重指纹轮询，带输入框/弹窗防打扰保护与 15s 平滑自刷新（含 `TestAppDocumentCacheControl` 与 `version-checker.test.ts`）。
- **具名多线路网络探针与质量双条 (`network_monitors`, `lib/network-monitor-utils.ts`, `probe-quality.ts`)**: 新增可回滚迁移 `1792454400_add_network_monitor_name.go` 与 5 段式批量导入，卡片展示前 5 条探针（按多机共有度优先排序），并为延迟（`TimerIcon`）与丢包（`WifiOffIcon`）分段 LED 条配置独立语义图标与同源阈值。
- **横向滚轮拖拽、指标口径校正与 60 FPS 卡片优化 (`DenseServerCard`, `system-card-stats`)**: 新增 `useHorizontalScroll` 解决隐藏滚动条标签栏无法滚轮/拖拽触达问题；负载率与规格徽章统一按逻辑线程数 `threads` 归一化；合并 `requestAnimationFrame` 秒级 `rt_metrics` 更新，修复空 GPU `-Infinity%`、零流量回退旧快照与子串地域误判。
- **Schale / Aozora 全站界面、深浅双主题与令牌指纹管理 (`internal/site/`)**: 落地三视图切换器（高密度矩阵 / 经典仪表盘 / 紧凑表格）、深色模式渐变蒙版、`/settings/tokens-fingerprints` 令牌与硬件指纹全生命周期弹窗、多服务器全局告警切换（`GlobalAlertsSheet`）及 `/system/:id` 七分区详情页。
