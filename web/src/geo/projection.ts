import { geoEqualEarth, type GeoProjection } from "d3-geo";
import { offset, type GeoSample } from "./interpolate";

/** Right-hand map inset in px: log panel width (320) plus a 16 px gutter on each side. */
export const MAP_RIGHT_INSET = 352;

const MARGIN = 24;
const HEADING_PROBE_KM = 20;
const SEAM_JUMP_PX = 40;

/**
 * Equal Earth projection centred on lon 12 and fitted to leave room for the log panel.
 * Narrow viewports keep a minimal positive extent so the fit never inverts.
 * @param width map width in px
 * @param height map height in px
 */
export function createProjection(width: number, height: number): GeoProjection {
  return geoEqualEarth()
    .rotate([-12, 0])
    .fitExtent(
      [
        [MARGIN, MARGIN],
        [Math.max(MARGIN + 1, width - MAP_RIGHT_INSET), Math.max(MARGIN + 1, height - MARGIN)],
      ],
      { type: "Sphere" },
    );
}

/**
 * Screen-space heading in degrees for an SVG rotate(), where 0 points up.
 * Probes 20 km ahead; near the projection seam the probe lands across the map, so it
 * probes backward instead and reverses the direction.
 * @param projection projection from createProjection
 * @param sample position and true heading
 */
export function screenHeading(projection: GeoProjection, sample: GeoSample): number {
  const here = projection([sample.lon, sample.lat]);
  const ahead = offset(sample, HEADING_PROBE_KM);
  const aheadPt = projection([ahead.lon, ahead.lat]);
  if (!here || !aheadPt) return sample.heading;

  let dx = aheadPt[0] - here[0];
  let dy = aheadPt[1] - here[1];
  if (Math.hypot(dx, dy) > SEAM_JUMP_PX) {
    const behind = offset(sample, -HEADING_PROBE_KM);
    const behindPt = projection([behind.lon, behind.lat]);
    if (!behindPt) return sample.heading;
    dx = here[0] - behindPt[0];
    dy = here[1] - behindPt[1];
  }
  return ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
}
