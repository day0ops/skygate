import { distanceKm, initialBearing, interpolateSample, type GeoSample } from "../geo/interpolate";
import type { Airport, Flight } from "../types";

/** Interval between server flight updates; each glide spans exactly one tick. */
const TICK_MS = 1000;
/** Jumps longer than this are teleports (reconnects, new flights), not motion to animate. */
const SNAP_KM = 1500;

interface Segment {
  from: GeoSample;
  to: GeoSample;
  t0: number;
}

/**
 * Per-flight motion store that glides each plane from where it currently is to its latest
 * sample over one server tick, so 1 Hz updates render as continuous motion.
 */
export class FlightMotion {
  private readonly segments = new Map<string, Segment>();

  /**
   * Starts a new glide toward target from the flight's current interpolated position.
   * @param id flight id
   * @param target latest sample for the flight
   * @param now timestamp in ms, same clock as current()
   */
  push(id: string, target: GeoSample, now: number): void {
    const prior = this.current(id, now);
    const from = !prior || distanceKm(prior, target) > SNAP_KM ? target : prior;
    this.segments.set(id, { from, to: target, t0: now });
  }

  /**
   * Interpolated sample at now, or undefined for an unknown flight. Never mutate the result.
   * @param id flight id
   * @param now timestamp in ms, same clock as push()
   */
  current(id: string, now: number): GeoSample | undefined {
    const seg = this.segments.get(id);
    if (!seg) return undefined;
    return interpolateSample(seg.from, seg.to, (now - seg.t0) / TICK_MS);
  }

  /**
   * Forgets a flight.
   * @param id flight id
   */
  delete(id: string): void {
    this.segments.delete(id);
  }
}

/**
 * Where a flight should be drawn. Airborne flights use their live position; landed flights
 * park at the destination keeping their last heading; everything else waits at the origin
 * pointing toward the destination.
 * @param flight flight to place
 * @param airportsByCode airports keyed by IATA code
 * @param last the flight's current drawn sample, used to keep a landed plane's heading
 * @returns the target sample, or undefined when it has no position and an airport is unknown
 */
export function flightTarget(
  flight: Flight,
  airportsByCode: Map<string, Airport>,
  last?: GeoSample,
): GeoSample | undefined {
  if (flight.position) {
    const { lat, lon, heading } = flight.position;
    return { lat, lon, heading };
  }
  const origin = airportsByCode.get(flight.originCode);
  const dest = airportsByCode.get(flight.destinationCode);
  if (!origin || !dest) return undefined;

  if (flight.status === "landed") {
    return { lat: dest.lat, lon: dest.lon, heading: last?.heading ?? initialBearing(origin, dest) };
  }
  return { lat: origin.lat, lon: origin.lon, heading: initialBearing(origin, dest) };
}
