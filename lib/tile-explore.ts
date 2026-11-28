import type { Map as MapInstance } from "maplibre-gl";
import { crowDistance, positionSchema, type Position } from "./model";
import type { ExploreFeature } from "./explore";

function representative(geometry: GeoJSON.Geometry): GeoJSON.Position | undefined {
  switch (geometry.type) {
    case "Point": return geometry.coordinates;
    case "MultiPoint": return geometry.coordinates[0];
    case "LineString": return geometry.coordinates[Math.floor(geometry.coordinates.length / 2)];
    case "MultiLineString": return geometry.coordinates[0]?.[Math.floor(geometry.coordinates[0].length / 2)];
    case "Polygon":
    case "MultiPolygon": {
      const vertices = geometry.type === "Polygon" ? geometry.coordinates[0] : geometry.coordinates[0]?.[0];
      if (!vertices?.length) return;
      return [vertices.reduce((a, b) => a + b[0], 0) / vertices.length, vertices.reduce((a, b) => a + b[1], 0) / vertices.length];
    }
    default: return;
  }
}

export function mappedFeatures(map: MapInstance, origin: Position): ExploreFeature[] {
  if (!map.isStyleLoaded() || map.getZoom() < 12) return [];
  const features = map.queryRenderedFeatures();
  const seen = new Set<string>();
  return features.flatMap((feature): ExploreFeature[] => {
    const { sourceLayer, properties, geometry } = feature;
    const name = typeof properties.name === "string" ? properties.name.trim() : "";
    const kind = properties.subclass || properties.class;
    let category: ExploreFeature["kind"] | undefined;
    if (sourceLayer === "park") category = "Park";
    else if (sourceLayer === "poi") {
      if (kind === "toilets" || kind === "restroom") category = "Restroom";
      if (kind === "drinking_water") category = "Drinking water";
      if (kind === "viewpoint") category = "Viewpoint";
      if (kind === "trailhead") category = "Trailhead";
      if (kind === "park") category = "Park";
    } else if (sourceLayer === "transportation" || sourceLayer === "transportation_name") {
      if (properties.subclass === "cycleway") category = "Cycling";
      else if (properties.class === "path" && /\bgreenway\b/i.test(name)) category = "Greenway";
      else if (properties.class === "path" && /\b(waterfront|riverwalk|river walk|towpath)\b/i.test(name)) category = "Waterfront path";
      else if (properties.class === "path" && name) category = "Trail";
    }
    if (!category || properties.access === "private" || properties.access === "no") return [];
    const sample = representative(geometry);
    const parsed = positionSchema.safeParse(sample?.slice(0, 2));
    if (!parsed.success || crowDistance(origin, parsed.data) > 3500) return [];
    const label = name || category;
    const id = `tile:${category}:${name || parsed.data.map(value => value.toFixed(3)).join(",")}`;
    if (seen.has(id)) return [];
    seen.add(id);
    return [{ id, kind: category, place: { label, coordinates: parsed.data } }];
  }).sort((a, b) => crowDistance(origin, a.place.coordinates) - crowDistance(origin, b.place.coordinates)).slice(0, 50);
}
