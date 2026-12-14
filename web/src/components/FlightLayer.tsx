import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import type { GeoProjection } from "d3-geo";
import { screenHeading } from "../geo/projection";
import { FlightMotion, flightTarget } from "../motion/flightMotion";
import { routableFlights } from "./routableFlights";
import type { Airport, Flight } from "../types";

const PLANE_PATH =
  "M21 16v-2l-8-5V3.5c0-.83-.67-1.5-1.5-1.5S10 2.67 10 3.5V9l-8 5v2l8-2.5V19l-2.5 1.5V22l4-1 4 1v-1.5L13 19v-5.5l8 2.5z";
/** PLANE_PATH is drawn in a 24 px box; shift it so the plane rotates about its centre. */
const PLANE_CENTER_OFFSET = -12;

interface FlightLayerProps {
  projection: GeoProjection;
  flights: Map<string, Flight>;
  airports: Airport[];
}

/**
 * Planes for every flight whose airports are known, faded at the left and right map seams. React
 * renders the elements and status classes on each update; a requestAnimationFrame loop writes plane
 * transforms straight to the DOM so per-frame motion never re-renders React.
 * @param projection projection from createProjection
 * @param flights latest flight state keyed by id
 * @param airports known airports
 */
export function FlightLayer({ projection, flights, airports }: FlightLayerProps) {
  const [motion] = useState(() => new FlightMotion());
  const [planeNodes] = useState(() => new Map<string, SVGGElement>());
  // Last Flight object pushed per id. useFlightSocket keeps unchanged flights by reference, so
  // identity tells which flights actually updated; re-pushing the rest would restart their glides.
  const [lastPushed] = useState(() => new Map<string, Flight>());
  const airportsByCode = useMemo(() => new Map(airports.map((a) => [a.code, a])), [airports]);
  const visible = useMemo(() => routableFlights(flights, airportsByCode), [flights, airportsByCode]);

  useLayoutEffect(() => {
    const now = performance.now();
    const current = new Set<string>();
    for (const flight of visible) {
      current.add(flight.id);
      if (lastPushed.get(flight.id) === flight) continue;
      const target = flightTarget(flight, airportsByCode, motion.current(flight.id, now));
      if (!target) continue;
      motion.push(flight.id, target, now);
      lastPushed.set(flight.id, flight);
    }
    for (const id of lastPushed.keys()) {
      if (current.has(id)) continue;
      motion.delete(id);
      lastPushed.delete(id);
    }
  }, [visible, airportsByCode, motion, lastPushed]);

  // Place planes before paint so a new plane never flashes at the SVG origin.
  useLayoutEffect(() => {
    drawPlanes(projection, motion, planeNodes, performance.now());
  }, [visible, projection, motion, planeNodes]);

  useEffect(() => {
    // jsdom may not provide requestAnimationFrame; the layout effects above still place planes.
    if (typeof requestAnimationFrame !== "function") return;
    let frame = requestAnimationFrame(function tick(now) {
      drawPlanes(projection, motion, planeNodes, now);
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [projection, motion, planeNodes]);

  return (
    <g className="planes" mask="url(#sphere-fade)">
      {visible.map((flight) => (
        <g
          key={flight.id}
          className={`plane status-${flight.status}`}
          data-testid={`flight-${flight.id}`}
          ref={(node) => {
            if (!node) return;
            planeNodes.set(flight.id, node);
            return () => {
              planeNodes.delete(flight.id);
            };
          }}
        >
          <g className="plane-body">
            <path d={PLANE_PATH} transform={`translate(${PLANE_CENTER_OFFSET},${PLANE_CENTER_OFFSET})`} />
          </g>
        </g>
      ))}
    </g>
  );
}

/** Writes every plane's interpolated screen transform directly to its DOM node, skipping unchanged ones. */
function drawPlanes(
  projection: GeoProjection,
  motion: FlightMotion,
  planeNodes: Map<string, SVGGElement>,
  now: number,
) {
  for (const [id, node] of planeNodes) {
    const sample = motion.current(id, now);
    if (!sample) continue;
    const point = projection([sample.lon, sample.lat]);
    if (!point) continue;
    const angle = screenHeading(projection, sample);
    const transform = `translate(${point[0]},${point[1]}) rotate(${angle})`;
    if (node.getAttribute("transform") !== transform) node.setAttribute("transform", transform);
  }
}
