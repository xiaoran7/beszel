# Beszel (Schale / Aozora UI Edition)

Lightweight server monitoring hub and agent built on [PocketBase](https://pocketbase.io/)—featuring Docker/Podman telemetry, S.M.A.R.T. & ZFS health, historical charts, and configurable alerts.

This fork (`v0.21.5`) extends upstream [henrygd/beszel](https://github.com/henrygd/beszel) with a **Schale / Blue Archive UI (`internal/site/`)**, 4-column segmented-LED server matrix cards, per-second `rt_metrics` streaming, interactive 3D server topology globe, three-network (CN Telecom/Unicom/Mobile) latency curves & packet-loss bars, and zero-disruption frontend version polling.

[![agent Docker Image Size](https://img.shields.io/docker/image-size/henrygd/beszel-agent/latest?logo=docker&label=agent%20image%20size)](https://hub.docker.com/r/henrygd/beszel-agent)
[![hub Docker Image Size](https://img.shields.io/docker/image-size/henrygd/beszel/latest?logo=docker&label=hub%20image%20size)](https://hub.docker.com/r/henrygd/beszel)
[![MIT license](https://img.shields.io/github/license/henrygd/beszel?color=%239944ee)](LICENSE)

![Beszel Schale Edition Dashboard](docs/images/dashboard-light.png)

## Key Enhancements over Upstream

- **Schale / Aozora UI & Tri-Mode Switcher**: Ambient skyline backdrop, light/dark parity, and instant switching among `Dense Matrix`, `Classic Gauges`, and `Compact Table` views.
- **Per-Second Realtime Stream (`rt_metrics`)**: Live `requestAnimationFrame`-batched CPU, memory, root FS, GPU, load (normalized by logical threads), and directional bandwidth updates.
- **3D Server Topology Globe & Three-Network Telemetry**: Offline Natural Earth 110m Canvas 3D globe with geodesic arcs and manual pin calibration, paired with batch-queried `1H`/`6H`/`24H` multi-carrier latency sparklines, RFC-style jitter, and 28-slot packet-loss bars.
- **Anti-Stale Frontend & Ops Hardening**: HTML `Cache-Control: no-cache` + dual-fingerprint (`script hash` + `HUB_VERSION`) background version polling with input-safe refresh guard, latest-sample chart X-axis anchoring, and `supplemental/scripts/sqlite-sidecar-guard` for Docker SQLite WAL safety.

## Screenshots

| Light Theme (Schale Ambient) | Dark Theme (Deep Contrast) |
| :---: | :---: |
| ![Dashboard Light](docs/images/dashboard-light.png) | ![Dashboard Dark](docs/images/dashboard-dark.png) |
| ![System Detail Light](docs/images/system-detail-light.png) | ![System Detail Dark](docs/images/system-detail-dark.png) |

| Network Monitors | Containers | Login |
| :---: | :---: | :---: |
| ![Network Monitors](docs/images/network-monitors.png) | ![Containers](docs/images/containers.png) | ![Login Page](docs/images/login.png) |

## Supported Metrics

- **Compute & Memory**: Host and Docker/Podman CPU (8-field breakdown incl. IRQ/SoftIRQ/Nice, socket count), RAM, Swap, and ZFS ARC (byte-precision `MemBytes`/`SwapBytes`).
- **Storage & Health**: Multi-partition usage & I/O, S.M.A.R.T. (NVMe/SATA/eMMC wear & Linux `mdraid`), and ZFS pool health/scrub status.
- **Network, Sensors & GPU**: Host/container bandwidth, connected Wi-Fi RSSI ([agent/wifi](agent/wifi/README.md)), temperatures, fan speeds, battery, and Nvidia/AMD/Intel GPU utilization & power.

## Quick Start (Docker Compose)

```yaml
services:
  beszel:
    image: "ghcr.io/xiaoran7/beszel:latest"
    container_name: "beszel"
    restart: unless-stopped
    ports:
      - "8090:8090"
    volumes:
      - ./beszel_data:/beszel_data
```

```bash
docker compose up -d
```

## Local Build & Verification

`internal/site/dist` is embedded into the Hub binary via `//go:embed all:dist` and must be built before running Go tests or `docker build`:

```bash
cd internal/site && npm ci && npm run build && cd ../..
go vet ./...
go test ./internal/hub/... ./internal/records/... ./internal/entities/...
```

## Upstream Attribution & Documentation

- **Upstream Repository**: [henrygd/beszel](https://github.com/henrygd/beszel) (MIT License, official docs at [beszel.dev](https://beszel.dev), upstream release history in [supplemental/CHANGELOG.md](supplemental/CHANGELOG.md)).
- **Fork Rules & Changelog**: Engineering rules in [AGENTS.md](AGENTS.md); fork changelog in [CHANGELOG.md](CHANGELOG.md); systemd guide in [supplemental/guides/systemd.md](supplemental/guides/systemd.md).

## License

Licensed under the [MIT License](LICENSE).
