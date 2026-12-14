import { describe, expect, it } from "vitest";
import { createProjection, MAP_RIGHT_INSET, screenHeading } from "./projection";

// Mirrors the seeded airports in internal/sim/seed.go.
const AIRPORTS: Record<string, [number, number]> = {
  SFO: [37.6213, -122.379],
  JFK: [40.6413, -73.7781],
  LHR: [51.47, -0.4543],
  FRA: [50.0379, 8.5622],
  DXB: [25.2532, 55.3657],
  SIN: [1.3644, 103.9915],
  NRT: [35.772, 140.3929],
  SYD: [-33.9399, 151.1753],
  GRU: [-23.4356, -46.4731],
  ORD: [41.9742, -87.9073],
};

describe("createProjection on a narrow viewport", () => {
  it("returns finite points", () => {
    const p = createProjection(320, 600);
    for (const [lat, lon] of Object.values(AIRPORTS)) {
      const pt = p([lon, lat]);
      expect(pt).not.toBeNull();
      expect(Number.isFinite(pt![0]) && Number.isFinite(pt![1])).toBe(true);
    }
  });

  it("does not mirror the map", () => {
    const p = createProjection(320, 600);
    const [lhrX] = p([AIRPORTS.LHR[1], AIRPORTS.LHR[0]])!;
    const [dxbX] = p([AIRPORTS.DXB[1], AIRPORTS.DXB[0]])!;
    expect(dxbX).toBeGreaterThan(lhrX);
  });
});

describe("createProjection", () => {
  const p = createProjection(1440, 900);
  const x = (code: string) => {
    const [lat, lon] = AIRPORTS[code];
    return p([lon, lat])![0];
  };

  it("orders SFO, FRA, NRT left to right", () => {
    expect(x("SFO")).toBeLessThan(x("FRA"));
    expect(x("FRA")).toBeLessThan(x("NRT"));
  });

  it("keeps every airport clear of the log panel", () => {
    for (const code of Object.keys(AIRPORTS)) {
      expect(x(code)).toBeLessThan(1440 - MAP_RIGHT_INSET);
    }
  });
});

describe("screenHeading", () => {
  const p = createProjection(1440, 900);

  it("points right when heading east at the equator", () => {
    const h = screenHeading(p, { lat: 0, lon: 0, heading: 90 });
    expect(Math.abs(h - 90)).toBeLessThan(2);
  });

  it("never flips across the projection seam", () => {
    for (let lon = 160; lon !== -160; lon = lon >= 180 ? -178 : lon + 2) {
      const h = screenHeading(p, { lat: 45, lon, heading: 90 });
      expect(Math.abs(h - 90)).toBeLessThan(20);
    }
  });

  it("uses the backward probe inside the seam window", () => {
    // The 20 km probe at lat 45 spans ~0.25 deg, so only lons just west of -168 cross the seam.
    for (let i = 0; i <= 20; i++) {
      const lon = -168.5 + i * 0.05;
      const h = screenHeading(p, { lat: 45, lon, heading: 90 });
      expect(Math.abs(h - 90)).toBeLessThan(20);
    }
  });
});
