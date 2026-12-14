import { feature } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import landJson from "world-atlas/land-110m.json";

const landTopo = landJson as unknown as Topology<{ land: GeometryCollection }>;

/** 110m land polygons, bundled statically so the map never fetches at runtime. */
export const land: GeoJSON.Feature | GeoJSON.FeatureCollection = feature(
  landTopo,
  landTopo.objects.land,
);
