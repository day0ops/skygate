import { useMemo, type ReactNode } from "react";
import { geoGraticule10, geoPath, type GeoPermissibleObjects, type GeoProjection } from "d3-geo";
import { land } from "../geo/world";
import type { Airport } from "../types";

/** Label nudges for airports whose default label would collide with a neighbour. */
const LABEL_OFFSETS: Record<string, [number, number]> = { LHR: [-30, -6], FRA: [8, 12] };
const DEFAULT_LABEL_OFFSET: [number, number] = [8, -7];
/** Seconds between adjacent airports' pulse phases so the rings do not beat in unison. */
const PULSE_STAGGER_S = 0.26;
/** Width in px of the fade where layers meet the projection seam at the map's left and right edges. */
const SEAM_FADE_PX = 32;
/** Degrees either side of the seam, so each edge meridian lands on its own side of the map. */
const SEAM_EPSILON = 1e-6;

const graticule = geoGraticule10();

/** The meridians just either side of the antimeridian of the projection's centre: the map's left and right edges. */
function seamMeridians(projection: GeoProjection): GeoPermissibleObjects {
  const seam = 180 - projection.rotate()[0];
  const meridian = (lon: number) => [
    [lon, -90],
    [lon, 0],
    [lon, 90],
  ];
  return { type: "MultiLineString", coordinates: [meridian(seam - SEAM_EPSILON), meridian(seam + SEAM_EPSILON)] };
}

interface WorldMapProps {
  projection: GeoProjection;
  airports: Airport[];
  children?: ReactNode;
  overlay?: ReactNode;
}

/**
 * Full-viewport SVG world map drawn in layers: ocean, graticule, land, children, airports,
 * overlay. Also defines the `sphere-fade` mask that fades layers out at the left and right map edges,
 * where the projection seam cuts routes and planes.
 * @param projection projection from createProjection, sized to the viewport
 * @param airports airports to mark and label
 * @param children layers drawn below the airports (routes, effects)
 * @param overlay layers drawn above the airports (planes)
 */
export function WorldMap({ projection, airports, children, overlay }: WorldMapProps) {
  const base = useMemo(() => {
    const path = geoPath(projection);
    const [[x0, y0], [x1, y1]] = path.bounds({ type: "Sphere" });
    return {
      seam: path(seamMeridians(projection)) ?? "",
      graticule: path(graticule) ?? "",
      land: path(land) ?? "",
      // A fixed user-space region, so the mask does not follow per-frame bbox changes of what it masks.
      fadeRegion: {
        x: x0 - SEAM_FADE_PX,
        y: y0 - SEAM_FADE_PX,
        width: x1 - x0 + 2 * SEAM_FADE_PX,
        height: y1 - y0 + 2 * SEAM_FADE_PX,
      },
    };
  }, [projection]);

  return (
    // No viewBox: CSS sizes the SVG to the viewport, so user units are the px the projection was fitted to.
    <svg id="map" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Live flight map">
      <defs>
        <filter id="sphere-blur" filterUnits="userSpaceOnUse" {...base.fadeRegion}>
          <feGaussianBlur stdDeviation={8} />
        </filter>
        <mask id="sphere-fade" maskUnits="userSpaceOnUse" {...base.fadeRegion}>
          <rect {...base.fadeRegion} fill="white" />
          <path d={base.seam} fill="none" stroke="black" strokeWidth={SEAM_FADE_PX} filter="url(#sphere-blur)" />
        </mask>
      </defs>
      <rect className="ocean" width="100%" height="100%" />
      <path className="graticule" d={base.graticule} />
      <path className="land" d={base.land} />
      {children}
      <g className="airports">
        {airports.map((airport, i) => {
          const point = projection([airport.lon, airport.lat]);
          if (!point) return null;
          const [x, y] = point;
          const [dx, dy] = LABEL_OFFSETS[airport.code] ?? DEFAULT_LABEL_OFFSET;
          return (
            <g key={airport.code} className="airport" data-testid={`airport-${airport.code}`}>
              <circle
                className="airport-pulse"
                cx={x}
                cy={y}
                r={3}
                style={{ animationDelay: `${-i * PULSE_STAGGER_S}s` }}
              />
              <circle className="airport-dot" cx={x} cy={y} r={3.5} />
              <text className="airport-label" x={x + dx} y={y + dy}>
                {airport.code}
              </text>
            </g>
          );
        })}
      </g>
      {overlay}
    </svg>
  );
}
