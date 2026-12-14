import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { SNAPSHOT_GRACE_MS } from "../motion/snapshotGrace";
import { ActivityLog } from "./ActivityLog";
import type { LogEntry } from "../types";

function entry(id: number, overrides: Partial<LogEntry> = {}): LogEntry {
  return {
    id,
    time: "12:00:00",
    flightNumber: `SK${id}`,
    originCode: "SFO",
    destinationCode: "JFK",
    status: "airborne",
    ...overrides,
  };
}

describe("ActivityLog", () => {
  it("renders flight, route and status pill for every entry in order", () => {
    render(
      <ActivityLog
        entries={[entry(2, { status: "landed" }), entry(1, { status: "departed" })]}
        connectedAt={0}
      />,
    );

    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent("12:00:00");
    expect(items[0]).toHaveTextContent("SK2 SFO→JFK");
    expect(items[0].querySelector(".pill")).toHaveTextContent("landed");
    expect(items[0].querySelector(".pill")).toHaveClass("status-landed");
    expect(items[1]).toHaveTextContent("SK1 SFO→JFK");
    expect(items[1].querySelector(".pill")).toHaveClass("status-departed");
  });

  it("shows the Live activity heading in a panel", () => {
    render(<ActivityLog entries={[]} connectedAt={0} />);
    expect(screen.getByText("Live activity")).toBeInTheDocument();
    expect(document.getElementById("log")).toHaveClass("panel");
  });

  it("does not animate the first render, then animates only new rows", () => {
    const { rerender } = render(<ActivityLog entries={[entry(1), entry(2)]} connectedAt={0} />);
    expect(document.querySelectorAll(".log-enter")).toHaveLength(0);

    rerender(<ActivityLog entries={[entry(3), entry(1), entry(2)]} connectedAt={0} />);
    const items = screen.getAllByRole("listitem");
    expect(items[0]).toHaveClass("log-enter");
    expect(items[1]).not.toHaveClass("log-enter");
    expect(items[2]).not.toHaveClass("log-enter");
  });

  describe("FLIP", () => {
    afterEach(() => {
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    });

    function renderShift() {
      // jsdom has no layout, so stack rows 20 px apart by list position.
      vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockImplementation(function (this: HTMLElement) {
        return Array.from(this.parentElement?.children ?? []).indexOf(this) * 20;
      });
      const raf = vi.fn(() => 1);
      vi.stubGlobal("requestAnimationFrame", raf);
      const { rerender } = render(<ActivityLog entries={[entry(1), entry(2)]} connectedAt={0} />);
      rerender(<ActivityLog entries={[entry(3), entry(1), entry(2)]} connectedAt={0} />);
      return raf;
    }

    it("eases shifted rows in the next frame", () => {
      expect(renderShift()).toHaveBeenCalledTimes(1);
    });

    it("skips the animation frame while the tab is hidden", () => {
      vi.spyOn(document, "hidden", "get").mockReturnValue(true);
      expect(renderShift()).not.toHaveBeenCalled();
    });
  });

  describe("snapshot grace", () => {
    afterEach(() => vi.useRealTimers());

    it("skips log-enter for rows first seen within the grace window, not after", () => {
      vi.useFakeTimers();
      vi.setSystemTime(10_000);
      const connectedAt = 10_000;
      const { rerender } = render(<ActivityLog entries={[]} connectedAt={connectedAt} />);

      rerender(<ActivityLog entries={[entry(1), entry(2)]} connectedAt={connectedAt} />);
      expect(document.querySelectorAll(".log-enter")).toHaveLength(0);

      vi.setSystemTime(connectedAt + SNAPSHOT_GRACE_MS + 1);
      rerender(<ActivityLog entries={[entry(3), entry(1), entry(2)]} connectedAt={connectedAt} />);
      const items = screen.getAllByRole("listitem");
      expect(items[0]).toHaveClass("log-enter");
      expect(items[1]).not.toHaveClass("log-enter");
    });
  });
});
