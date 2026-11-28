import { crowDistance, positionSchema, type Place, type Position } from "./model";

export const featureKinds = ["Park", "Trail", "Trailhead", "Greenway", "Waterfront path", "Cycling", "Restroom", "Drinking water", "Viewpoint"] as const;
export type ExploreFeature = { id: string; kind: typeof featureKinds[number]; place: Place };
type Element = {
  type?: string; id?: number; lat?: number; lon?: number;
  center?: { lat: number; lon: number }; tags?: Record<string, string>;
};

export function parseExploreFeatures(elements: Element[], origin: Position) {
  return elements.flatMap((element): ExploreFeature[] => {
    const tags = element.tags;
    if (!tags || !element.id || tags.access === "private" || tags.access === "no" || tags.highway === "construction" || tags.disused === "yes") return [];
    let kind: ExploreFeature["kind"] | undefined;
    if (tags.amenity === "toilets") kind = "Restroom";
    else if (tags.amenity === "drinking_water") kind = "Drinking water";
    else if (tags.tourism === "viewpoint") kind = "Viewpoint";
    else if (tags.highway === "trailhead" || tags.information === "trailhead") kind = "Trailhead";
    else if (tags.leisure === "park") kind = "Park";
    else if (tags.highway === "cycleway" || tags.cycleway === "track" || tags.cycleway === "lane") kind = "Cycling";
    else if (tags.name && /\bgreenway\b/i.test(tags.name)) kind = "Greenway";
    else if (tags.name && /\b(waterfront|riverwalk|river walk|canal towpath)\b/i.test(tags.name)) kind = "Waterfront path";
    else if (["path", "footway", "track"].includes(tags.highway) && tags.name) kind = "Trail";
    if (!kind) return [];
    const coords = positionSchema.safeParse([element.lon ?? element.center?.lon, element.lat ?? element.center?.lat]);
    if (!coords.success || crowDistance(origin, coords.data) > 4000) return [];
    return [{ id: `${element.type}/${element.id}`, kind, place: { label: tags.name?.trim().slice(0, 170) || kind, coordinates: coords.data } }];
  }).sort((a, b) => crowDistance(origin, a.place.coordinates) - crowDistance(origin, b.place.coordinates)).slice(0, 65);
}
