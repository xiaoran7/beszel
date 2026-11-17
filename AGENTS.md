# 项目规则

## 工作约定

- 仅在本项目内维护规则、记忆与产物；开工先查 `git status --short`，保留其他会话未提交改动，提交、推送（`gitea` / `github` 双远端）与部署按用户明确授权分步执行。
- 文档描述须与当前 `beszel.go`、`internal/site/package.json` 及真实构建测试一致；公开署名统一用 `Tanner`。
- 严禁提交凭据、私钥、Cookie、真实个人资料、内网 IP 或运行态 PocketBase 数据库（`pb_data` / `beszel_data`）。
- 发版或部署须同步递增 `beszel.go` 与 `internal/site/package.json` 版本号（Helm chart `appVersion` 保持上游镜像基线不变）；纯文档维护不虚构发版。
- `readme.md` 放启动、特性与上游溯源，本文件放工程边界，`CHANGELOG.md` 放本分支演进，`supplemental/CHANGELOG.md` 保留上游原始记录，`MEMORY.md` 放偏好；统一 UTF-8 无 BOM + 纯 LF 与半角双引号 `""`。
- 临时产物放已忽略的临时目录，测试或构建收尾主动清理本次启动的临时进程。

## 项目边界

- **上游溯源**：保留上游 [henrygd/beszel](https://github.com/henrygd/beszel)（MIT）版权、许可证与 `SECURITY.md`；本仓库定制集中在 `internal/site/`（Schale / Aozora UI 监控前端、秒级 `rt_metrics` 卡片、探针显示名与版本轮询）、`internal/hub/`（HTML `no-cache`、Gzip 放行 `/_/`）及 `supplemental/scripts/sqlite-sidecar-guard`。
- **构建与 `go:embed` 前置铁律**：`internal/site/dist` 被 `.gitignore` 忽略且根 `Dockerfile` 直接 `COPY` 预构建产物；跑 `go test ./...` 或 `docker build` 前，必须先执行 `cd internal/site && npm run build` 生成最新 `dist/`，否则 `go:embed all:dist` 报错或打入旧前端。
- **反代与存储红线**：自定义 Gzip 中间件必须跳过 `/_/`（PocketBase 自带压缩，二次压缩会损坏后台 HTML）；外部容器切勿将缺失的 SQLite `-wal`/`-shm` 单文件直接 bind-mount（Docker 会自动建空目录致 `SQLITE_CANTOPEN(14)`，生产由 `sqlite-sidecar-guard` 兜底）。
- **验证门禁**：前端 `cd internal/site && npm run build`；后端 `go vet ./...`、`go test ./internal/hub/... ./internal/records/... ./internal/entities/...`。长期偏好见 [MEMORY.md](MEMORY.md)。
