import { describe, expect, it } from "vitest";
import { distanceKm, initialBearing, interpolateSample, offset } from "./interpolate";

describe("interpolateSample", () => {
  it("returns the endpoints at u=0 and u=1", () => {
    const a = { lat: 37.6213, lon: -122.379, heading: 70 };
    const b = { lat: 40.6413, lon: -73.7781, heading: 80 };
    const s0 = interpolateSample(a, b, 0);
    const s1 = interpolateSample(a, b, 1);
    for (const k of ["lat", "lon", "heading"] as const) {
      expect(s0[k]).toBeCloseTo(a[k], 6);
      expect(s1[k]).toBeCloseTo(b[k], 6);
    }
  });

  it("stays on the meridian heading north", () => {
    const mid = interpolateSample(
      { lat: 10, lon: 20, heading: 0 },
      { lat: 12, lon: 20, heading: 0 },
      0.5,
    );
    expect(mid.lon).toBeCloseTo(20, 4);
    expect(mid.lat).toBeGreaterThan(10);
    expect(mid.lat).toBeLessThan(12);
    expect(Math.abs(mid.heading)).toBeLessThan(0.5);
  });

  it("crosses the antimeridian the short way", () => {
    const a = { lat: 50, lon: 179.5, heading: 90 };
    const b = { lat: 50, lon: -179.5, heading: 90 };
    for (let i = 0; i <= 10; i++) {
      const s = interpolateSample(a, b, i / 10);
      expect(Math.abs(s.lon)).toBeGreaterThanOrEqual(179);
    }
  });

  it("turns monotonically through a 90 degree turn", () => {
    const a = { lat: 0, lon: 0, heading: 0 };
    const b = { lat: 0.64, lon: 0.64, heading: 90 };
    let prev = -Infinity;
    for (let i = 0; i <= 10; i++) {
      const { heading } = interpolateSample(a, b, i / 10);
      expect(heading).toBeGreaterThanOrEqual(-0.5);
      expect(heading).toBeLessThanOrEqual(90.5);
      expect(heading).toBeGreaterThanOrEqual(prev - 1e-6);
      prev = heading;
    }
  });

  it("clamps u and returns b for coincident samples", () => {
    const a = { lat: 1, lon: 1, heading: 10 };
    const b = { lat: 1, lon: 1, heading: 50 };
    expect(interpolateSample(a, b, 0.5)).toEqual(b);
    const c = { lat: 2, lon: 2, heading: 10 };
    expect(interpolateSample(a, c, 5).lat).toBeCloseTo(2, 6);
    expect(interpolateSample(a, c, -1).lat).toBeCloseTo(1, 6);
  });
});

describe("bearing and distance", () => {
  it("heads east along the equator", () => {
    expect(initialBearing({ lat: 0, lon: 0 }, { lat: 0, lon: 10 })).toBeCloseTo(90, 6);
  });

  it("measures great-circle distance", () => {
    const d = distanceKm({ lat: 37.6213, lon: -122.379 }, { lat: 40.6413, lon: -73.7781 });
    expect(d).toBeGreaterThan(4100);
    expect(d).toBeLessThan(4200);
  });

  it("offsets forward and backward along the heading", () => {
    const s = { lat: 0, lon: 0, heading: 90 };
    const f = offset(s, 100);
    const b = offset(s, -100);
    expect(f.lon).toBeGreaterThan(0);
    expect(b.lon).toBeLessThan(0);
    expect(distanceKm(s, f)).toBeCloseTo(100, 3);
  });
});
