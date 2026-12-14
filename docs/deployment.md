# Deployment

skygate is a single stateless binary.

> [!IMPORTANT]
> All state is in memory, so a restart starts a fresh operation and every replica runs its own independent simulation.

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

> [!NOTE]
> Because each replica simulates its own flights, a dashboard routed to a different release after a reconnect shows that release's operation.

## CI and releases

The [ci](../.github/workflows/ci.yml) workflow runs on every push and pull request. It checks `gofmt`, runs golangci-lint and the Go tests, runs the dashboard tests and fails if the committed build in `internal/web/static` is stale. On pushes to `main` it also builds the image and pushes it tagged `sha-<commit>`.

To cut a release, run the [Release](../.github/workflows/release.yml) workflow from the Actions tab on `main` and pick a `patch`, `minor` or `major` bump. It tags the next version, creates a GitHub release with generated notes, builds the image with `BUILD_VERSION` set to the tag, pushes it and adds the image reference to the release notes.

Images are pushed to Google Artifact Registry (`REGISTRY` and `REPO_PATH` in the workflows) using Workload Identity Federation.

> [!IMPORTANT]
> The repository needs these two secrets, or the push steps fail:


| Secret | Purpose |
|---|---|
| `WIF_PROVIDER` | Full resource name of the Workload Identity Provider. |
| `WIF_SERVICE_ACCOUNT` | Service account allowed to push to the registry. |
