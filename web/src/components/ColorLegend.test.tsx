import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { ColorLegend } from "./ColorLegend";

describe("ColorLegend", () => {
  it("lists every status group in order", () => {
    render(<ColorLegend />);
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Boarding",
      "Airborne",
      "Delayed / Holding",
      "Landed",
      "Cancelled",
    ]);
  });

  it("colours each swatch with its status token", () => {
    render(<ColorLegend />);
    const swatch = screen.getByText("Delayed / Holding").querySelector<HTMLElement>(".legend-swatch");
    expect(swatch?.style.backgroundColor).toBe("var(--status-amber)");
  });
});
