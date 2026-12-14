# Simulation

The simulator in `internal/sim` ticks once a second. Every tick it may spawn a flight and advances each existing flight through its lifecycle. Every change is pushed to the WebSocket stream and the gRPC fleet stream, and the dashboard interpolates between ticks so planes move smoothly.

## Network

- **Airports:** SFO, ORD, JFK, GRU, LHR, FRA, DXB, SIN, NRT and SYD, at their real coordinates.
- **Aircraft:** a pool of 8. A flight is only spawned when an aircraft is free, and the aircraft is released when the flight lands or is cancelled.
- **Traffic:** a new flight every 6 seconds, up to 12 active flights. Landed and cancelled flights do not count towards the limit.

## Lifecycle

Durations are compressed so a full flight plays out in a minute or two.

```mermaid
stateDiagram-v2
    direction LR
    [*] --> scheduled
    scheduled --> delayed
    scheduled --> boarding
    delayed --> boarding
    delayed --> cancelled
    boarding --> departed
    boarding --> cancelled
    departed --> airborne
    airborne --> holding
    holding --> airborne
    airborne --> landed
    landed --> [*]
    cancelled --> [*]
```

| Stage | Duration | Next |
|---|---|---|
| `scheduled` | 10 s | `delayed` for 20% of flights, otherwise `boarding`. |
| `delayed` | 5 to 29 s (the delay in minutes, played as seconds) | `boarding`, or `cancelled` for 15% of delayed flights. |
| `boarding` | 8 s | `departed`, or `cancelled` for 2.5% of on-time flights. |
| `departed` | 4 s | `airborne`. |
| `airborne` | Route length at 75 km/s, at least 5 s | `landed`, or `holding` for 28% of flights. |
| `holding` | One 12 s racetrack lap | `airborne` for the final approach. |
| `landed`, `cancelled` | 8 s | Removed. |

About 5% of all flights are cancelled.

> [!NOTE]
> Hold and cancel decisions are derived from the flight ID, so they are stable for the life of a flight.

## Routes

Flights follow the great circle between airports, so long-haul routes curve towards the poles the way real ones do. The reported heading is the initial bearing towards the destination. Routes that cross the Pacific wrap at the edge of the dashboard map.

## Holding

A holding flight leaves its route at a fix 250 km before the destination (at least halfway along the route) and flies one lap of a right-hand racetrack: a turn, an outbound leg, a turn and an inbound leg back to the fix. It then returns to `airborne` and completes the approach. The racetrack has 800 km legs and a 220 km turn radius, scaled down on short routes.

> [!NOTE]
> The lap takes a fixed 12 s, which is faster than cruise speed, so the pattern is large enough to see on a world map.

## Changing a flight through the API

`PATCH /v1/flights/{id}/status` and the gRPC `UpdateFlightStatus` set a status directly.

> [!TIP]
> Changes are not applied instantly. On its next tick (up to a second later) the simulator notices the change, restarts that stage's timer and broadcasts the update, then carries on from there.

| Status set | Behaviour |
|---|---|
| `delayed` | Gets a delay of 5 to 29 s, then boards or cancels as usual. |
| `holding` | Flies a racetrack lap starting where the plane is, then resumes its route from the same point. |
| `landed`, `cancelled` | Releases the aircraft, then the flight is removed after 8 s. |
| `scheduled`, `boarding`, `departed` | Restarts from that stage. A flight sent back to the ground forgets any earlier hold. |
| `airborne` | Resumes the route, from the hold entry point if the flight has held. |
