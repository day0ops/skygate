import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { FlightLayer } from "./FlightLayer";
import { createProjection } from "../geo/projection";
import type { Airport, Flight } from "../types";

const sfo: Airport = { code: "SFO", name: "San Francisco Intl", city: "San Francisco", lat: 37.6213, lon: -122.379, gates: [] };
const nrt: Airport = { code: "NRT", name: "Narita Intl", city: "Tokyo", lat: 35.772, lon: 140.3929, gates: [] };
const projection = createProjection(1600, 900);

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
    position: { lat: 45, lon: 170, heading: 280, progress: 0.4 },
    ...overrides,
  };
}

function layer(f: Flight, airports: Airport[] = [sfo, nrt]) {
  return layerOf([f], airports);
}

function layerOf(flights: Flight[], airports: Airport[] = [sfo, nrt]) {
  return (
    <svg>
      <FlightLayer projection={projection} flights={new Map(flights.map((f) => [f.id, f]))} airports={airports} />
    </svg>
  );
}

function drawnPoint(id: string): [number, number] {
  const transform = screen.getByTestId(`flight-${id}`).getAttribute("transform")!;
  const match = /translate\(([-\d.]+),([-\d.]+)\)/.exec(transform)!;
  return [Number(match[1]), Number(match[2])];
}

function expectDrawnAt(id: string, lon: number, lat: number) {
  const [x, y] = projection([lon, lat])!;
  const [dx, dy] = drawnPoint(id);
  expect(dx).toBeCloseTo(x, 1);
  expect(dy).toBeCloseTo(y, 1);
}

/** Pins performance.now() and drives the animation loop by hand. */
function controlTime() {
  let clock = 0;
  let tick: FrameRequestCallback | undefined;
  vi.spyOn(performance, "now").mockImplementation(() => clock);
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    tick = cb;
    return 1;
  });
  vi.stubGlobal("cancelAnimationFrame", () => {});
  return {
    set(ms: number) {
      clock = ms;
    },
    frame(ms: number) {
      clock = ms;
      tick!(ms);
    },
  };
}

describe("FlightLayer", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("renders a plane coloured by status, faded at the map seams", () => {
    render(layer(flight()));

    const plane = screen.getByTestId("flight-fl-1");
    expect(plane).toHaveClass("plane", "status-airborne");
    expect(plane.parentElement).toHaveAttribute("mask", "url(#sphere-fade)");
  });

  it("places the plane at its projected position", () => {
    render(layer(flight()));

    const [x, y] = projection([170, 45])!;
    const transform = screen.getByTestId("flight-fl-1").getAttribute("transform")!;
    const match = /translate\(([-\d.]+),([-\d.]+)\) rotate\(([-\d.]+)\)/.exec(transform);
    expect(match).not.toBeNull();
    expect(Number(match![1])).toBeCloseTo(x, 1);
    expect(Number(match![2])).toBeCloseTo(y, 1);
  });

  it("updates the status class on rerender", () => {
    const { rerender } = render(layer(flight()));
    rerender(layer(flight({ status: "holding" })));

    expect(screen.getByTestId("flight-fl-1")).toHaveClass("status-holding");
    expect(screen.getByTestId("flight-fl-1")).not.toHaveClass("status-airborne");
  });

  it("skips flights whose airports are unknown", () => {
    render(layer(flight(), [sfo]));

    expect(screen.queryByTestId("flight-fl-1")).not.toBeInTheDocument();
  });

  it("does not restart an in-flight glide when another flight updates", () => {
    const time = controlTime();
    const a1 = flight({ position: { lat: 45, lon: 170, heading: 90, progress: 0.4 } });
    // About 80 km east of a1.
    const a2 = flight({ position: { lat: 45, lon: 171, heading: 90, progress: 0.41 } });
    const other = flight({ id: "fl-2", position: { lat: 40, lon: -150, heading: 90, progress: 0.5 } });

    const { rerender } = render(layerOf([a1]));
    time.set(1000);
    rerender(layerOf([a2]));
    time.set(1500);
    rerender(layerOf([a2, other]));
    time.frame(2000);

    expectDrawnAt("fl-1", 171, 45);
  });

  it("skips rewriting a plane transform that has not changed", () => {
    const time = controlTime();
    render(layer(flight()));
    const setAttribute = vi.spyOn(screen.getByTestId("flight-fl-1"), "setAttribute");

    time.frame(1000);
    time.frame(1000);

    expect(setAttribute).not.toHaveBeenCalledWith("transform", expect.anything());
  });

  it("forgets a removed flight, so it snaps when it returns", () => {
    const time = controlTime();
    const before = flight({ position: { lat: 45, lon: 170, heading: 90, progress: 0.4 } });
    // About 500 km away: under the snap threshold, so it would glide if motion state survived.
    const after = flight({ position: { lat: 45, lon: 176.4, heading: 90, progress: 0.5 } });

    const { rerender } = render(layerOf([before]));
    time.set(1000);
    rerender(layerOf([]));
    expect(screen.queryByTestId("flight-fl-1")).not.toBeInTheDocument();

    time.set(2000);
    rerender(layerOf([after]));
    time.frame(2000);

    expectDrawnAt("fl-1", 176.4, 45);
  });
});
