import { describe, expect, it } from "vitest";
import { diffStatuses } from "./statusEffects";
import type { Airport, Flight, FlightStatus } from "../types";

const sfo: Airport = { code: "SFO", name: "San Francisco Intl", city: "San Francisco", lat: 37.6, lon: -122.4, gates: [] };
const nrt: Airport = { code: "NRT", name: "Narita Intl", city: "Tokyo", lat: 35.8, lon: 140.4, gates: [] };
const airports = new Map([sfo, nrt].map((a) => [a.code, a]));

function flight(id: string, status: FlightStatus): Flight {
  return {
    id,
    flightNumber: "SK1",
    originCode: "SFO",
    destinationCode: "NRT",
    aircraftId: "ac-1",
    status,
    scheduledDeparture: "2026-01-01T00:00:00Z",
    scheduledArrival: "2026-01-01T10:00:00Z",
  };
}

const flightsOf = (...fs: Flight[]) => new Map(fs.map((f) => [f.id, f]));

describe("diffStatuses", () => {
  it("emits nothing for the initial snapshot", () => {
    const flights = flightsOf(...Array.from({ length: 10 }, (_, i) => flight(`f${i}`, "landed")));

    expect(diffStatuses(new Map(), flights, airports)).toEqual([]);
  });

  it("emits two ripples at the destination on landing", () => {
    const ripples = diffStatuses(new Map([["f1", "airborne"]]), flightsOf(flight("f1", "landed")), airports);

    expect(ripples).toHaveLength(2);
    expect(ripples.map((r) => r.key)).toEqual(["f1-landed-a", "f1-landed-b"]);
    for (const r of ripples) expect(r).toMatchObject({ kind: "landed", lat: nrt.lat, lon: nrt.lon });
    expect(ripples.map((r) => r.delayMs)).toEqual([1000, 1220]);
  });

  it("emits one ripple at the origin on cancellation", () => {
    const ripples = diffStatuses(new Map([["f1", "boarding"]]), flightsOf(flight("f1", "cancelled")), airports);

    expect(ripples).toEqual([{ key: "f1-cancelled", kind: "cancelled", lat: sfo.lat, lon: sfo.lon, delayMs: 0 }]);
  });

  it("places departed and delayed at the origin and holding at the destination", () => {
    const prev = new Map<string, FlightStatus>([["a", "boarding"], ["b", "boarding"], ["c", "airborne"]]);
    const flights = flightsOf(flight("a", "departed"), flight("b", "delayed"), flight("c", "holding"));

    const [a, b, c] = diffStatuses(prev, flights, airports);

    expect(a).toMatchObject({ kind: "departed", lat: sfo.lat });
    expect(b).toMatchObject({ kind: "delayed", lat: sfo.lat });
    expect(c).toMatchObject({ kind: "holding", lat: nrt.lat });
  });

  it("emits nothing for a position-only update", () => {
    expect(diffStatuses(new Map([["f1", "airborne"]]), flightsOf(flight("f1", "airborne")), airports)).toEqual([]);
  });

  it("emits nothing for transitions outside the five kinds", () => {
    expect(diffStatuses(new Map([["f1", "scheduled"]]), flightsOf(flight("f1", "boarding")), airports)).toEqual([]);
  });

  it("emits nothing when the airport is unknown", () => {
    const f = { ...flight("f1", "landed"), destinationCode: "XXX" };

    expect(diffStatuses(new Map([["f1", "airborne"]]), flightsOf(f), airports)).toEqual([]);
  });
});
