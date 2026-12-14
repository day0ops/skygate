import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { StatsBar } from "./StatsBar";

function statValue(label: string) {
  return screen.getByText(label).closest(".stat")?.querySelector("dd")?.textContent;
}

describe("StatsBar", () => {
  it("labels each stat with its value", () => {
    render(<StatsBar activeFlights={12} eventsPerSecond={7} holding={2} theme="dark" onToggleTheme={() => {}} />);
    expect(statValue("Active")).toBe("12");
    expect(statValue("Events/s")).toBe("7");
    expect(statValue("Holding")).toBe("2");
  });

  it("contains the theme toggle", () => {
    const onToggleTheme = vi.fn();
    render(<StatsBar activeFlights={0} eventsPerSecond={0} holding={0} theme="dark" onToggleTheme={onToggleTheme} />);
    fireEvent.click(screen.getByRole("button", { name: "Switch to light theme" }));
    expect(onToggleTheme).toHaveBeenCalledOnce();
  });
});
