# Deployment

skygate is a single stateless binary. All state is in memory, so a restart starts a fresh operation and every replica runs its own independent simulation.

## Docker

The [Dockerfile](../Dockerfile) builds the dashboard with Bun, compiles the Go binary and ships it on a distroless, non-root base image.

```bash
make docker
docker run --rm -p 8080:8080 -p 9090:9090 skygate:dev
```

Pass `BUILD_VERSION` to stamp the build shown in the dashboard footer:

```bash
docker build --build-arg BUILD_VERSION=v0.4.1 -t skygate:v0.4.1 .
```

## Helm

The chart in [`charts/skygate`](../charts/skygate) deploys one Deployment and a Service exposing the `http` and `grpc` ports, with liveness and readiness probes on `/healthz` and `/readyz`.

```bash
helm install skygate charts/skygate \
  --set image.repository=<registry>/skygate \
  --set image.tag=v0.4.1
```

| Value | Default | Purpose |
|---|---|---|
| `image.repository` | `skygate` | Image repository. |
| `image.tag` | `dev` | Image tag. |
| `image.pullPolicy` | `IfNotPresent` | Image pull policy. |
| `replicaCount` | `1` | Number of replicas. |
| `version` | `v1` | Canary label, exposed as `VERSION`. |
| `color` | `blue` | Canary colour, exposed as `COLOR`. |
| `ports.http` | `8080` | HTTP port. |
| `ports.grpc` | `9090` | gRPC port. |
| `chaos.panicEnabled` | `false` | Enables `/v1/chaos/panic`. |
| `resources` | `{}` | Container resources. |

## Canary demos

Deploy two releases with different `version` and `color` values behind a gateway and split traffic between them. The dashboard badge and `GET /v1/meta` show which release served each request, so the split is visible live:

```bash
helm install skygate-v1 charts/skygate --set version=v1 --set color=blue
helm install skygate-v2 charts/skygate --set version=v2 --set color=green
```

Because each replica simulates its own flights, a dashboard routed to a different release after a reconnect shows that release's operation.
