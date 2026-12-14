import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { FlightRoutes } from "./FlightRoutes";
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
    ...overrides,
  };
}

function routes(f: Flight, airports: Airport[] = [sfo, nrt]) {
  return (
    <svg>
      <FlightRoutes projection={projection} flights={new Map([[f.id, f]])} airports={airports} />
    </svg>
  );
}

describe("FlightRoutes", () => {
  it("renders one route per flight coloured by status, faded at the map seams", () => {
    const { container } = render(routes(flight()));

    const paths = container.querySelectorAll(".route");
    expect(paths).toHaveLength(1);
    expect(paths[0]).toHaveClass("status-airborne");
    expect(paths[0].getAttribute("d")).toMatch(/^M/);
    expect(paths[0].parentElement).toHaveAttribute("mask", "url(#sphere-fade)");
  });

  it("splits a route that crosses the antimeridian instead of streaking across the map", () => {
    const { container } = render(routes(flight()));

    const d = container.querySelector(".route")!.getAttribute("d")!;
    expect(d.match(/M/g)!.length).toBeGreaterThan(1);
  });

  it("updates the status class on rerender", () => {
    const { container, rerender } = render(routes(flight()));
    rerender(routes(flight({ status: "holding" })));

    expect(container.querySelector(".route")).toHaveClass("status-holding");
  });

  it("skips flights whose airports are unknown", () => {
    const { container } = render(routes(flight(), [sfo]));

    expect(container.querySelectorAll(".route")).toHaveLength(0);
  });
});
