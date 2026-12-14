import { useMemo } from "react";
import { geoInterpolate, geoPath, type GeoProjection } from "d3-geo";
import { routableFlights } from "./routableFlights";
import type { Airport, Flight } from "../types";

/** Route sample fractions 0, 0.02, ..., 1: dense enough for smooth arcs and antimeridian clipping. */
const ROUTE_STEPS = Array.from({ length: 51 }, (_, i) => i / 50);

interface FlightRoutesProps {
  projection: GeoProjection;
  flights: Map<string, Flight>;
  airports: Airport[];
}

/**
 * Great-circle route arc per flight, coloured by status and faded at the left and right map seams.
 * Built from a sampled LineString so d3 clips arcs that cross the antimeridian.
 * @param projection projection from createProjection
 * @param flights latest flight state keyed by id
 * @param airports known airports
 */
export function FlightRoutes({ projection, flights, airports }: FlightRoutesProps) {
  const airportsByCode = useMemo(() => new Map(airports.map((a) => [a.code, a])), [airports]);
  const path = useMemo(() => geoPath(projection), [projection]);
  // Arcs depend only on the endpoints, so status updates reuse the cached path; a new projection or airport list resets it.
  const arcCache = useMemo(() => new Map<string, string>(), [path, airportsByCode]);

  function arc(originCode: string, destCode: string): string {
    const key = `${originCode}-${destCode}`;
    let d = arcCache.get(key);
    if (d === undefined) {
      const origin = airportsByCode.get(originCode)!;
      const dest = airportsByCode.get(destCode)!;
      const along = geoInterpolate([origin.lon, origin.lat], [dest.lon, dest.lat]);
      const line: GeoJSON.LineString = { type: "LineString", coordinates: ROUTE_STEPS.map(along) };
      d = path(line) ?? "";
      arcCache.set(key, d);
    }
    return d;
  }

  return (
    <g className="routes" mask="url(#sphere-fade)">
      {routableFlights(flights, airportsByCode).map((flight) => (
        <path
          key={flight.id}
          className={`route status-${flight.status}`}
          d={arc(flight.originCode, flight.destinationCode)}
        />
      ))}
    </g>
  );
}
