import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { geoPath } from "d3-geo";
import { WorldMap } from "./WorldMap";
import { createProjection } from "../geo/projection";
import type { Airport } from "../types";

const sfo: Airport = { code: "SFO", name: "San Francisco Intl", city: "San Francisco", lat: 37.6213, lon: -122.379, gates: [] };
const nrt: Airport = { code: "NRT", name: "Narita Intl", city: "Tokyo", lat: 35.772, lon: 140.3929, gates: [] };

describe("WorldMap", () => {
  it("renders every airport with its code label", () => {
    render(<WorldMap projection={createProjection(1600, 900)} airports={[sfo, nrt]} />);

    expect(document.getElementById("map")).toBeInTheDocument();
    expect(screen.getByTestId("airport-SFO")).toHaveTextContent("SFO");
    expect(screen.getByTestId("airport-NRT")).toHaveTextContent("NRT");
  });

  it("draws children below the airports and the overlay above them", () => {
    render(
      <WorldMap projection={createProjection(1600, 900)} airports={[sfo]} overlay={<g data-testid="overlay" />}>
        <g data-testid="child" />
      </WorldMap>,
    );

    const airport = screen.getByTestId("airport-SFO");
    const follows = (a: Element, b: Element) =>
      Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(screen.getByTestId("child"), airport)).toBe(true);
    expect(follows(airport, screen.getByTestId("overlay"))).toBe(true);
  });

  it("is exposed to assistive tech as a single labelled image", () => {
    render(<WorldMap projection={createProjection(1600, 900)} airports={[]} />);

    expect(screen.getByRole("img", { name: "Live flight map" })).toBe(document.getElementById("map"));
  });

  it("defines a sphere-fade mask on a fixed region that fades only the left and right seam", () => {
    const projection = createProjection(1600, 900);
    render(<WorldMap projection={projection} airports={[]} />);

    const mask = document.querySelector("mask#sphere-fade")!;
    expect(mask.getAttribute("maskUnits")).toBe("userSpaceOnUse");
    for (const attr of ["x", "y", "width", "height"]) expect(Number(mask.getAttribute(attr))).not.toBeNaN();

    const [[x0], [x1]] = geoPath(projection).bounds({ type: "Sphere" });
    const centre = (x0 + x1) / 2;
    const d = mask.querySelector("path[stroke='black']")!.getAttribute("d")!;
    const xs = Array.from(d.matchAll(/[ML]([-\d.]+),/g), (m) => Number(m[1]));
    expect(xs.length).toBeGreaterThan(0);
    // Every faded point sits near the left or right edge, never across the top or bottom.
    for (const x of xs) expect(Math.abs(x - centre)).toBeGreaterThan((x1 - x0) / 4);
  });
});
