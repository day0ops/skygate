# API reference

skygate serves the dashboard, REST API, WebSocket stream and metrics on `PORT` (default `8080`), and gRPC on `GRPC_PORT` (default `9090`). The full REST contract is published at `GET /v1/openapi.yaml`.

## REST

### Flights and airports

| Method | Path | Description |
|---|---|---|
| `GET` | `/v1/flights` | Lists flights. Optional `status`, `origin` and `destination` query filters. |
| `GET` | `/v1/flights/{id}` | Gets one flight. |
| `GET` | `/v1/flights/{id}/position` | Gets a flight's current position. Returns `409` when the flight is not in the air. |
| `POST` | `/v1/flights` | Creates a flight from `flightNumber`, `originCode`, `destinationCode` and `aircraftId`. |
| `PATCH` | `/v1/flights/{id}/status` | Sets a flight's status. The simulator picks it up on the next tick. |
| `GET` | `/v1/airports` | Lists airports. |
| `GET` | `/v1/airports/{code}` | Gets one airport by IATA code. |

A flight looks like this. `gate` is present once boarding starts, `position` while a flight is in the air, and `delayMinutes` when it has been delayed.

```json
{
  "id": "flt_3e2491bb",
  "flightNumber": "SK2487",
  "originCode": "FRA",
  "destinationCode": "GRU",
  "aircraftId": "acf_9c1d2e7a",
  "status": "airborne",
  "scheduledDeparture": "2026-12-13T00:12:58Z",
  "scheduledArrival": "2026-12-13T00:15:01Z",
  "gate": "D2",
  "position": { "lat": 21.4, "lon": -14.2, "heading": 221.6, "progress": 0.31 }
}
```

`heading` is in degrees true and `progress` runs from 0 at the origin to 1 at the destination. Statuses are `scheduled`, `delayed`, `boarding`, `departed`, `airborne`, `holding`, `landed` and `cancelled`.

Setting a status through the API restarts that stage of the lifecycle:

```bash
curl -X PATCH localhost:8080/v1/flights/flt_3e2491bb/status \
  -H 'Content-Type: application/json' -d '{"status":"holding"}'
```

See [Simulation](simulation.md#changing-a-flight-through-the-api) for how each status behaves.

### Bookings

| Method | Path | Description |
|---|---|---|
| `POST` | `/v1/bookings` | Creates a booking from `flightId`, `passengerName`, `seat` and `class` (`economy`, `business` or `first`). Returns `201`. |
| `GET` | `/v1/bookings/{id}` | Gets one booking. |
| `DELETE` | `/v1/bookings/{id}` | Deletes a booking. Returns `204`. |

### Metadata and identity

| Method | Path | Description |
|---|---|---|
| `GET` | `/v1/meta` | Returns `version`, `color` and `buildVersion`. The dashboard badge reads this, which makes canary routing visible. |
| `GET` | `/v1/whoami` | Echoes every request header as received, to show exactly what the gateway forwarded. |

> [!WARNING]
> `/v1/whoami` echoes headers verbatim, including `Authorization` and cookies. Don't expose it publicly without a gateway policy in front of it.

### Health and metrics

| Method | Path | Description |
|---|---|---|
| `GET` | `/healthz` | Liveness probe. |
| `GET` | `/readyz` | Readiness probe. |
| `GET` | `/metrics` | Prometheus metrics, including request count and duration per route. |

### Chaos

> [!IMPORTANT]
> Fault injection applies to every HTTP request, including the dashboard and WebSocket upgrade, until it is reset. Health, metrics and the chaos endpoints themselves are exempt.

| Method | Path | Body | Effect |
|---|---|---|---|
| `POST` | `/v1/chaos/delay` | `{"durationMs": 500}` | Adds latency to every request. `0` resets it. |
| `POST` | `/v1/chaos/error-rate` | `{"rate": 0.2, "status": 503}` | Fails that fraction of requests with the given status (default `500`). `0` resets it. |
| `GET` | `/v1/chaos/panic` | | Crashes the process. Only enabled with `CHAOS_PANIC_ENABLED=true`. |

```bash
curl -X POST localhost:8080/v1/chaos/error-rate \
  -H 'Content-Type: application/json' -d '{"rate":0.2,"status":503}'
```

> [!CAUTION]
> `/v1/chaos/panic` takes the process down. Leave `CHAOS_PANIC_ENABLED` off anywhere you don't want a single request to restart the pod.

## WebSocket

`GET /ws/flights` upgrades to a WebSocket. On connect it sends every current flight, then one message per flight change:

```json
{ "type": "flight_update", "flight": { "id": "flt_3e2491bb", "status": "airborne", "...": "..." } }
```

> [!IMPORTANT]
> The server sends a fresh snapshot on every connection, so a client that reconnects should replace its local state, not merge into it.

## gRPC

The services are defined in [`proto/`](../proto).

> [!NOTE]
> Server reflection is not enabled, so pass the proto files to tools like [grpcurl](https://github.com/fullstorydev/grpcurl).

| Service | RPC | Description |
|---|---|---|
| `skygate.lookup.v1.FlightLookupService` | `GetFlightStatus` | Returns a flight's status and delay. |
| `skygate.ops.v1.FlightOpsService` | `AssignGate` | Assigns a gate to a flight. |
| | `UpdateFlightStatus` | Sets a flight's status, like the REST `PATCH`. |
| | `StreamFleetStatus` | Streams every flight change. |

```bash
grpcurl -plaintext -import-path proto -proto ops/v1/ops.proto \
  -d '{"flight_id":"flt_3e2491bb","status":"cancelled"}' \
  localhost:9090 skygate.ops.v1.FlightOpsService/UpdateFlightStatus
```

### gRPC-JSON transcoding

`GetFlightStatus` carries a `google.api.http` annotation mapping it to `GET /v1/lookup/{flight_id}/status`.

> [!TIP]
> skygate has no REST handler for that path: it only works through a gateway with gRPC-JSON transcoding enabled, which makes it a ready-made transcoding demo.
