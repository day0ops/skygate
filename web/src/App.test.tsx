import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { App } from "./App";
import type { Flight, FlightStatus } from "./types";

function flight(id: string, status: FlightStatus): Flight {
  return {
    id,
    flightNumber: id,
    originCode: "SFO",
    destinationCode: "SFO",
    aircraftId: `ac-${id}`,
    status,
    scheduledDeparture: "2026-12-12T10:00:00Z",
    scheduledArrival: "2026-12-12T12:00:00Z",
  };
}

function statValue(label: string) {
  return screen.getByText(label).closest(".stat")?.querySelector("dd")?.textContent;
}

class FakeWebSocket {
  static latest: FakeWebSocket | null = null;
  constructor() {
    FakeWebSocket.latest = this;
  }
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  onclose: (() => void) | null = null;
  close() {}
}

describe("App", () => {
  beforeEach(() => {
    vi.stubGlobal("WebSocket", FakeWebSocket);
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        if (url === "/v1/meta") {
          return Promise.resolve({
            ok: true,
            json: async () => ({ version: "v1", color: "blue", buildVersion: "v0.3.0" }),
          });
        }
        if (url === "/v1/airports") {
          return Promise.resolve({
            ok: true,
            json: async () => [
              { code: "SFO", name: "San Francisco Intl", city: "San Francisco", lat: 37.6213, lon: -122.379, gates: [] },
            ],
          });
        }
        return Promise.reject(new Error(`unexpected fetch: ${url}`));
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders the map, log, stats, and legend together", async () => {
    await act(async () => {
      render(<App />);
    });

    expect(screen.getByText("SKYGATE")).toBeInTheDocument();
    expect(screen.getByRole("main")).toContainElement(document.getElementById("map"));
    // Complementary landmarks must be top level, not nested in main.
    expect(screen.getByRole("main")).not.toContainElement(screen.getByRole("complementary"));
    expect(screen.getByTestId("airport-SFO")).toBeInTheDocument();
    expect(screen.getByText("Live activity")).toBeInTheDocument();
    expect(screen.getByText("Active")).toBeInTheDocument();
    expect(screen.getByText("Boarding")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Switch to (light|dark) theme/ })).toBeInTheDocument();
    expect(screen.getByText("BUILD v0.3.0")).toBeInTheDocument();
  });

  it("counts active and holding flights, leaving out landed and cancelled ones", async () => {
    await act(async () => {
      render(<App />);
    });
    act(() => {
      const flights = [
        flight("SK1", "holding"),
        flight("SK2", "airborne"),
        flight("SK3", "holding"),
        flight("SK4", "landed"),
        flight("SK5", "cancelled"),
      ];
      for (const f of flights) {
        FakeWebSocket.latest?.onmessage?.({ data: JSON.stringify({ type: "flight_update", flight: f }) });
      }
    });

    expect(statValue("Active")).toBe("3");
    expect(statValue("Holding")).toBe("2");
  });
});
