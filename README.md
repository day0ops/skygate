<div align="center">

# skygate

*A living flight-ops demo: a simulated airline operation with a live mission control dashboard, built to make API gateway demos feel real.*

[![ci](https://github.com/day0ops/skygate/actions/workflows/ci.yml/badge.svg)](https://github.com/day0ops/skygate/actions/workflows/ci.yml)
[![release](https://img.shields.io/github/v/release/day0ops/skygate)](https://github.com/day0ops/skygate/releases)
[![go version](https://img.shields.io/github/go-mod/go-version/day0ops/skygate)](go.mod)
[![license](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)

</div>

## What is it

skygate runs a small airline in real time. Flights are scheduled, board, depart, fly great-circle routes between ten real airports, sometimes hold or get delayed or cancelled, and land. Every change is exposed over REST, gRPC and a WebSocket stream, so there is always live traffic to route, secure, rate-limit and observe through a gateway.

The dashboard shows the operation on a real world map with smoothly animated planes, status ripples and a live activity log, in light and dark themes.

![skygate dashboard in dark mode](images/skygate-dashboard.png)

## Components

| Path | Purpose |
|---|---|
| `cmd/skygate/` | Entry point. Wires the simulator, REST, gRPC and WebSocket servers into one binary. |
| `internal/sim/` | Flight simulator: spawns flights, advances their lifecycle every second, computes great-circle positions and racetrack holds. |
| `internal/store/` | In-memory store for airports, aircraft, flights and bookings. |
| `internal/domain/` | Shared types (flights, airports, aircraft, bookings, statuses). |
| `internal/rest/` | REST API: flights, airports, bookings, metadata, health, chaos fault injection and the OpenAPI spec. |
| `internal/grpcapi/` | gRPC services: `FlightLookupService` and `FlightOpsService` (gate assignment, status updates, fleet stream). |
| `internal/ws/` | WebSocket hub that sends a snapshot on connect and then streams every flight update. |
| `internal/metrics/` | Prometheus RED metrics for every request. |
| `internal/web/` | Embeds the built dashboard (`internal/web/static`, committed build output). |
| `web/` | Dashboard source: React, TypeScript, Vite and d3-geo. |
| `proto/` | Protobuf definitions for the gRPC services. |
| `charts/skygate/` | Helm chart. |

## Getting started

### Prerequisites

- [Go](https://go.dev/dl/) 1.27.5 or later
- [Bun](https://bun.sh) to build or test the dashboard
- [buf](https://buf.build/docs/installation) to regenerate gRPC code (only when changing `proto/`)
- [Docker](https://docs.docker.com/get-docker/) and [Helm](https://helm.sh/docs/intro/install/) for container and cluster deployments

### Run locally

```bash
make run
```

Open http://localhost:8080 for the dashboard. The REST API is on the same port and gRPC listens on `:9090`.

> [!TIP]
> The dashboard is served from the committed build in `internal/web/static`, so `make run` needs no Bun.

After changing anything under `web/`, rebuild it before running:

```bash
make ui-build
make run
```

### Build and test

| Command | What it does |
|---|---|
| `make build` | Builds all Go packages. |
| `make test` | Runs the Go tests. |
| `make ui-build` | Builds the dashboard into `internal/web/static`. |
| `make ui-test` | Runs the dashboard tests. |
| `make proto` | Regenerates gRPC code from `proto/`. |
| `make docker` | Builds the `skygate:dev` image. |
| `make helm-lint` | Lints the Helm chart. |

> [!IMPORTANT]
> Commit the rebuilt `internal/web/static` alongside any change under `web/`. CI fails if the committed build is stale.

### Configuration

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `8080` | HTTP port for the dashboard, REST API, WebSocket and metrics. |
| `GRPC_PORT` | `9090` | gRPC port. |
| `VERSION` | `dev` | Canary label shown in the dashboard badge and `/v1/meta`, e.g. `v1` or `v2`. |
| `COLOR` | `blue` | Canary colour shown in the dashboard badge and `/v1/meta`. |
| `BUILD_VERSION` | `dev` | Software build version shown in the dashboard footer. |
| `CHAOS_PANIC_ENABLED` | `false` | Enables the `/v1/chaos/panic` endpoint. |

## Documentation

- [API reference](docs/api.md): REST endpoints, WebSocket stream, gRPC services, gRPC-JSON transcoding and chaos fault injection.
- [Simulation](docs/simulation.md): flight lifecycle, timings, holding patterns, delays and cancellations.
- [Deployment](docs/deployment.md): Docker image, Helm chart, CI and releases.

## License

Apache License 2.0. See [LICENSE](LICENSE).
