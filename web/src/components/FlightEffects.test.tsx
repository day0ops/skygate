import { afterEach, describe, expect, it, vi } from "vitest";
import { Profiler } from "react";
import { act, fireEvent, render } from "@testing-library/react";
import { FlightEffects } from "./FlightEffects";
import { SNAPSHOT_GRACE_MS } from "../motion/snapshotGrace";
import { createProjection } from "../geo/projection";
import type { Airport, Flight, FlightStatus } from "../types";

const sfo: Airport = { code: "SFO", name: "San Francisco Intl", city: "San Francisco", lat: 37.6213, lon: -122.379, gates: [] };
const nrt: Airport = { code: "NRT", name: "Narita Intl", city: "Tokyo", lat: 35.772, lon: 140.3929, gates: [] };
const projection = createProjection(1600, 900);

function flight(status: FlightStatus): Flight {
  return {
    id: "fl-1",
    flightNumber: "SK123",
    originCode: "SFO",
    destinationCode: "NRT",
    aircraftId: "ac-1",
    status,
    scheduledDeparture: "2026-01-01T00:00:00Z",
    scheduledArrival: "2026-01-01T10:00:00Z",
  };
}

function effects(status: FlightStatus, connectedAt = 0) {
  return (
    <svg>
      <FlightEffects projection={projection} flights={new Map([["fl-1", flight(status)]])} airports={[sfo, nrt]} connectedAt={connectedAt} />
    </svg>
  );
}

function stubReducedMotion(reduced: boolean) {
  vi.stubGlobal("matchMedia", () => ({ matches: reduced, addEventListener() {}, removeEventListener() {} }));
}

describe("FlightEffects", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("renders nothing for the initial snapshot", () => {
    const { container } = render(effects("landed"));

    expect(container.querySelectorAll(".ripple")).toHaveLength(0);
  });

  it("draws a double ripple at the projected destination on landing, the second delayed", () => {
    const { container, rerender } = render(effects("airborne"));
    rerender(effects("landed"));

    const circles = container.querySelectorAll<SVGCircleElement>(".ripple.ripple-landed");
    expect(circles).toHaveLength(2);
    const [x, y] = projection([nrt.lon, nrt.lat])!;
    expect(Number(circles[0].getAttribute("cx"))).toBeCloseTo(x, 1);
    expect(Number(circles[0].getAttribute("cy"))).toBeCloseTo(y, 1);
    expect(circles[0].style.animationDelay).toBe("1000ms");
    expect(circles[1].style.animationDelay).toBe("1220ms");
  });

  it("removes a ripple when its animation ends", () => {
    const { container, rerender } = render(effects("boarding"));
    rerender(effects("cancelled"));

    // jsdom lacks CSS animation support, so React listens for the prefixed event name.
    fireEvent(container.querySelector(".ripple")!, new Event("webkitAnimationEnd", { bubbles: true }));

    expect(container.querySelectorAll(".ripple")).toHaveLength(0);
  });

  it("draws no ripples under reduced motion", () => {
    stubReducedMotion(true);
    const { container, rerender } = render(effects("boarding"));
    rerender(effects("departed"));

    expect(container.querySelectorAll(".ripple")).toHaveLength(0);
  });

  it("draws a departure ripple at the origin when motion is allowed", () => {
    stubReducedMotion(false);
    const { container, rerender } = render(effects("boarding"));
    rerender(effects("departed"));

    expect(container.querySelector(".ripple")).toHaveClass("ripple-departed");
  });

  it("emits nothing while the tab is hidden", () => {
    vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    const { container, rerender } = render(effects("boarding"));
    rerender(effects("departed"));

    expect(container.querySelectorAll(".ripple")).toHaveLength(0);
  });

  it("drops a ripple after the fallback timeout without animationend", () => {
    vi.useFakeTimers();
    const { container, rerender } = render(effects("boarding"));
    rerender(effects("departed"));
    expect(container.querySelectorAll(".ripple")).toHaveLength(1);

    act(() => {
      vi.advanceTimersByTime(1600);
    });

    expect(container.querySelectorAll(".ripple")).toHaveLength(0);
  });

  it("keeps delayed landing rings until their animation can finish, then drops them", () => {
    vi.useFakeTimers();
    const { container, rerender } = render(effects("airborne"));
    rerender(effects("landed"));

    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(container.querySelectorAll(".ripple-landed")).toHaveLength(2);

    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(container.querySelectorAll(".ripple")).toHaveLength(0);
  });

  it("does not re-render for every update under reduced motion", () => {
    stubReducedMotion(true);
    let renders = 0;
    const profiled = (status: FlightStatus) => (
      <Profiler id="effects" onRender={() => renders++}>
        {effects(status)}
      </Profiler>
    );
    const { rerender } = render(profiled("boarding"));
    renders = 0;

    rerender(profiled("departed"));

    expect(renders).toBe(1);
  });

  it("ignores changes within the snapshot grace window after connect, then emits", () => {
    vi.useFakeTimers();
    const { container, rerender } = render(effects("boarding", Date.now()));
    rerender(effects("departed", Date.now()));
    expect(container.querySelectorAll(".ripple")).toHaveLength(0);

    const connectedAt = Date.now();
    vi.setSystemTime(connectedAt + SNAPSHOT_GRACE_MS + 1);
    rerender(effects("holding", connectedAt));

    expect(container.querySelector(".ripple")).toHaveClass("ripple-holding");
  });
});
