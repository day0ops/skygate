import type { Airport, Flight } from "../types";

/**
 * Flights whose origin and destination are both known, the only ones that can be drawn.
 * @param flights flight state keyed by id
 * @param airportsByCode airports keyed by IATA code
 */
export function routableFlights(flights: Map<string, Flight>, airportsByCode: Map<string, Airport>): Flight[] {
  return Array.from(flights.values()).filter(
    (f) => airportsByCode.has(f.originCode) && airportsByCode.has(f.destinationCode),
  );
}
