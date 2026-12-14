import { describe, expect, it } from "vitest";
import { FlightMotion, flightTarget } from "./flightMotion";
import { distanceKm, initialBearing, type GeoSample } from "../geo/interpolate";
import type { Airport, Flight } from "../types";

const sfo: Airport = { code: "SFO", name: "San Francisco Intl", city: "San Francisco", lat: 37.6213, lon: -122.379, gates: [] };
const nrt: Airport = { code: "NRT", name: "Narita Intl", city: "Tokyo", lat: 35.772, lon: 140.3929, gates: [] };
const airports = new Map([
  ["SFO", sfo],
  ["NRT", nrt],
]);

function flight(overrides: Partial<Flight> = {}): Flight {
  return {
    id: "fl-1",
    flightNumber: "SK123",
    originCode: "SFO",
    destinationCode: "NRT",
    aircraftId: "ac-1",
    status: "airborne",
    scheduledDeparture: "2026-01-01T00:00:00Z",
    scheduledArrival: "2026-01-01T10:00:00Z",
    ...overrides,
  };
}

const a: GeoSample = { lat: 40, lon: -150, heading: 90 };
// About 100 km east of a.
const b: GeoSample = { lat: 40, lon: -148.83, heading: 90 };

describe("FlightMotion", () => {
  it("snaps to the first sample", () => {
    const motion = new FlightMotion();
    motion.push("fl-1", a, 0);
    expect(motion.current("fl-1", 0)).toEqual(a);
  });

  it("glides between nearby samples over one tick", () => {
    const motion = new FlightMotion();
    motion.push("fl-1", a, 0);
    motion.push("fl-1", b, 1000);

    const mid = motion.current("fl-1", 1500)!;
    expect(distanceKm(a, b)).toBeGreaterThan(90);
    expect(distanceKm(a, b)).toBeLessThan(110);
    expect(mid.lon).toBeGreaterThan(a.lon);
    expect(mid.lon).toBeLessThan(b.lon);
    const end = motion.current("fl-1", 2000)!;
    expect(end.lat).toBeCloseTo(b.lat, 9);
    expect(end.lon).toBeCloseTo(b.lon, 9);
    expect(end.heading).toBeCloseTo(b.heading, 9);
  });

  it("snaps when the next sample is more than 1500 km away", () => {
    const motion = new FlightMotion();
    const far: GeoSample = { lat: 40, lon: -120, heading: 90 };
    motion.push("fl-1", a, 0);
    motion.push("fl-1", far, 1000);
    expect(motion.current("fl-1", 1000)).toEqual(far);
  });

  it("forgets deleted flights", () => {
    const motion = new FlightMotion();
    motion.push("fl-1", a, 0);
    motion.delete("fl-1");
    expect(motion.current("fl-1", 0)).toBeUndefined();
  });
});

describe("flightTarget", () => {
  it("uses the live position when there is one", () => {
    const position = { lat: 45, lon: 170, heading: 280, progress: 0.4 };
    expect(flightTarget(flight({ position }), airports)).toEqual({ lat: 45, lon: 170, heading: 280 });
  });

  it("parks a landed flight at its destination, keeping its last heading", () => {
    const last: GeoSample = { lat: 36, lon: 141, heading: 255 };
    expect(flightTarget(flight({ status: "landed" }), airports, last)).toEqual({
      lat: nrt.lat,
      lon: nrt.lon,
      heading: 255,
    });
  });

  it("parks a grounded flight at its origin, pointing toward the destination", () => {
    expect(flightTarget(flight({ status: "boarding" }), airports)).toEqual({
      lat: sfo.lat,
      lon: sfo.lon,
      heading: initialBearing(sfo, nrt),
    });
  });

  it("returns undefined when an airport is unknown", () => {
    expect(flightTarget(flight({ status: "boarding", originCode: "ZZZ" }), airports)).toBeUndefined();
  });
});
