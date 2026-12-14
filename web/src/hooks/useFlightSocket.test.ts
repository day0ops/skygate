import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useFlightSocket } from "./useFlightSocket";
import { SNAPSHOT_GRACE_MS } from "../motion/snapshotGrace";
import type { Flight, FlightUpdateMessage } from "../types";

class FakeWebSocket {
  static instances: FakeWebSocket[] = [];
  url: string;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  onclose: (() => void) | null = null;
  closed = false;

  constructor(url: string) {
    this.url = url;
    FakeWebSocket.instances.push(this);
  }

  close() {
    this.closed = true;
  }

  emitMessage(msg: FlightUpdateMessage) {
    this.onmessage?.({ data: JSON.stringify(msg) });
  }

  emitOpen() {
    this.onopen?.();
  }

  emitClose() {
    this.onclose?.();
  }
}

function flight(overrides: Partial<Flight> = {}): Flight {
  return {
    id: "fl-1",
    flightNumber: "UA123",
    originCode: "SFO",
    destinationCode: "JFK",
    aircraftId: "ac-1",
    status: "airborne",
    scheduledDeparture: "2026-01-01T00:00:00Z",
    scheduledArrival: "2026-01-01T05:00:00Z",
    position: { lat: 10, lon: 20, heading: 90, progress: 0.5 },
    ...overrides,
  };
}

describe("useFlightSocket", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    FakeWebSocket.instances = [];
    vi.stubGlobal("WebSocket", FakeWebSocket);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("upserts a flight from a flight_update message", async () => {
    const { result } = renderHook(() => useFlightSocket());
    const socket = FakeWebSocket.instances[0];
    const f = flight();

    await act(async () => {
      socket.emitMessage({ type: "flight_update", flight: f });
    });

    expect(result.current.flights.get(f.id)).toEqual(f);
  });

  it("reconnects 2s after the socket closes", async () => {
    renderHook(() => useFlightSocket());
    expect(FakeWebSocket.instances).toHaveLength(1);

    await act(async () => {
      FakeWebSocket.instances[0].emitClose();
    });
    expect(FakeWebSocket.instances).toHaveLength(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(FakeWebSocket.instances).toHaveLength(2);
  });

  it("removes a landed flight 8s after the status update", async () => {
    const { result } = renderHook(() => useFlightSocket());
    const socket = FakeWebSocket.instances[0];
    const landed = flight({ status: "landed" });

    await act(async () => {
      socket.emitMessage({ type: "flight_update", flight: landed });
    });
    expect(result.current.flights.has(landed.id)).toBe(true);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(7999);
    });
    expect(result.current.flights.has(landed.id)).toBe(true);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(result.current.flights.has(landed.id)).toBe(false);
  });

  it("removes a cancelled flight 8s after the update and logs a structured entry", async () => {
    const { result } = renderHook(() => useFlightSocket());
    const socket = FakeWebSocket.instances[0];
    const cancelled = flight({ status: "cancelled" });

    await act(async () => {
      socket.emitMessage({ type: "flight_update", flight: cancelled });
    });
    expect(result.current.flights.has(cancelled.id)).toBe(true);
    expect(result.current.log[0]).toMatchObject({
      flightNumber: "UA123",
      originCode: "SFO",
      destinationCode: "JFK",
      status: "cancelled",
    });
    expect(result.current.log[0].time).toMatch(/^\d{2}:\d{2}:\d{2}$/);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(8000);
    });
    expect(result.current.flights.has(cancelled.id)).toBe(false);
  });

  it("caps the activity log at 30 entries, newest first", async () => {
    const { result } = renderHook(() => useFlightSocket());
    const socket = FakeWebSocket.instances[0];

    await act(async () => {
      for (let i = 0; i < 31; i++) {
        socket.emitMessage({
          type: "flight_update",
          flight: flight({ id: `fl-${i}`, flightNumber: `UA${i}` }),
        });
      }
    });

    expect(result.current.log).toHaveLength(30);
    expect(result.current.log[0].flightNumber).toBe("UA30");
    expect(result.current.log[29].flightNumber).toBe("UA1");
  });

  it("logs a flight on first sight and on status changes, not on position-only updates", async () => {
    const { result } = renderHook(() => useFlightSocket());
    const socket = FakeWebSocket.instances[0];

    await act(async () => {
      socket.emitMessage({ type: "flight_update", flight: flight({ status: "boarding" }) });
      socket.emitMessage({ type: "flight_update", flight: flight({ status: "airborne" }) });
      socket.emitMessage({
        type: "flight_update",
        flight: flight({ status: "airborne", position: { lat: 11, lon: 21, heading: 90, progress: 0.6 } }),
      });
    });

    expect(result.current.log.map((e) => e.status)).toEqual(["airborne", "boarding"]);
  });

  async function reconnectAfterActive(status: "airborne" | "landed" = "airborne") {
    await act(async () => {
      FakeWebSocket.instances[0].emitOpen();
      FakeWebSocket.instances[0].emitMessage({ type: "flight_update", flight: flight({ status }) });
      FakeWebSocket.instances[0].emitClose();
      vi.advanceTimersByTime(2000);
    });
  }

  it("does not re-log a replayed flight with an unchanged status after a reconnect", async () => {
    const { result } = renderHook(() => useFlightSocket());
    await reconnectAfterActive();
    await act(async () => {
      FakeWebSocket.instances[1].emitOpen();
      FakeWebSocket.instances[1].emitMessage({ type: "flight_update", flight: flight() });
    });

    expect(result.current.log).toHaveLength(1);
  });

  it("logs a replayed flight whose status changed during the outage", async () => {
    const { result } = renderHook(() => useFlightSocket());
    await reconnectAfterActive();
    await act(async () => {
      FakeWebSocket.instances[1].emitOpen();
      FakeWebSocket.instances[1].emitMessage({ type: "flight_update", flight: flight({ status: "holding" }) });
    });

    expect(result.current.log.map((e) => e.status)).toEqual(["holding", "airborne"]);
  });

  it("forgets flights that never reappear after the snapshot grace", async () => {
    const { result } = renderHook(() => useFlightSocket());
    await reconnectAfterActive();
    await act(async () => {
      FakeWebSocket.instances[1].emitOpen();
      await vi.advanceTimersByTimeAsync(SNAPSHOT_GRACE_MS);
    });
    // Same id returns later with the same status: it is a new flight to the log.
    await act(async () => {
      FakeWebSocket.instances[1].emitMessage({ type: "flight_update", flight: flight() });
    });

    expect(result.current.log).toHaveLength(2);
  });

  it("counts events in the last second and resets every 1s", async () => {
    const { result } = renderHook(() => useFlightSocket());
    const socket = FakeWebSocket.instances[0];

    await act(async () => {
      socket.emitMessage({ type: "flight_update", flight: flight({ id: "a" }) });
      socket.emitMessage({ type: "flight_update", flight: flight({ id: "b" }) });
    });
    expect(result.current.eventsPerSecond).toBe(0); // not yet reported until the interval ticks

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(result.current.eventsPerSecond).toBe(2);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(result.current.eventsPerSecond).toBe(0);
  });

  it("clears flights and bumps connectedAt on reconnect, not on first open", async () => {
    const { result } = renderHook(() => useFlightSocket());
    expect(result.current.connectedAt).toBe(0);

    await act(async () => {
      FakeWebSocket.instances[0].emitOpen();
      FakeWebSocket.instances[0].emitMessage({ type: "flight_update", flight: flight() });
    });
    const first = result.current.connectedAt;
    expect(first).toBeGreaterThan(0);
    expect(result.current.flights.size).toBe(1);

    await act(async () => {
      FakeWebSocket.instances[0].emitClose();
      vi.advanceTimersByTime(2000);
    });
    vi.setSystemTime(Date.now() + 5000);
    await act(async () => {
      FakeWebSocket.instances[1].emitOpen();
    });

    expect(result.current.flights.size).toBe(0);
    expect(result.current.connectedAt).toBeGreaterThan(first);
  });
});
