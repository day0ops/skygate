import type { Airport, Flight, FlightStatus } from "../types";

/** Status changes that get a ripple on the map. */
export type RippleKind = "departed" | "delayed" | "holding" | "landed" | "cancelled";

/** One expanding ring at a geographic point. */
export interface Ripple {
  key: string;
  kind: RippleKind;
  lat: number;
  lon: number;
  /** Animation delay in ms, used to stagger and postpone landing rings. */
  delayMs: number;
}

function isRippleKind(status: FlightStatus): status is RippleKind {
  return status === "departed" || status === "delayed" || status === "holding" || status === "landed" || status === "cancelled";
}

/** Duration of the `.ripple` CSS animation in global.css; keep the two in sync. */
export const RIPPLE_DURATION_MS = 1100;

const SECOND_RING_DELAY_MS = 220;
// The plane finishes its last glide to the airport before the landing rings start.
const LANDED_DELAY_MS = 1000;
const AT_DESTINATION: ReadonlySet<RippleKind> = new Set<RippleKind>(["holding", "landed"]);

/**
 * Ripples for flights whose status changed into a ripple kind since `prev`.
 * Flights absent from `prev` are skipped so the initial snapshot stays quiet.
 * Landings emit two rings (keys end in `-a` and `-b`), delayed 1000 ms and 1220 ms.
 * @param prev last seen status per flight id
 * @param flights latest flights keyed by id
 * @param airports airports keyed by IATA code
 */
export function diffStatuses(
  prev: Map<string, FlightStatus>,
  flights: Map<string, Flight>,
  airports: Map<string, Airport>,
): Ripple[] {
  const ripples: Ripple[] = [];
  for (const flight of flights.values()) {
    const before = prev.get(flight.id);
    const kind = flight.status;
    if (before === undefined || before === kind || !isRippleKind(kind)) continue;
    const airport = airports.get(AT_DESTINATION.has(kind) ? flight.destinationCode : flight.originCode);
    if (!airport) continue;
    const at = { lat: airport.lat, lon: airport.lon, delayMs: 0 };
    if (kind === "landed") {
      ripples.push({ key: `${flight.id}-landed-a`, kind, ...at, delayMs: LANDED_DELAY_MS }, { key: `${flight.id}-landed-b`, kind, ...at, delayMs: LANDED_DELAY_MS + SECOND_RING_DELAY_MS });
    } else {
      ripples.push({ key: `${flight.id}-${kind}`, kind, ...at });
    }
  }
  return ripples;
}
