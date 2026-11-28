"use client";

import { useEffect, useRef, useState } from "react";
import maplibregl, { type GeoJSONSource, type Map as MapInstance } from "maplibre-gl";
import type { FeatureCollection, Geometry as GeoGeometry } from "geojson";
import { Crosshair, Layers3, Maximize, Minimize, Minus, Plus, X } from "lucide-react";
import { crowDistance, destination, elevationSamples, KM_PER_MILE, type Place, type Point, type Position, type Route, type Units } from "@/lib/model";
import type { MapStyle } from "@/lib/storage";
import { mapModes, routeColors, routeSpans, type RouteMode } from "@/lib/map-visuals";
import type { ExploreFeature } from "@/lib/explore";
import { mappedFeatures } from "@/lib/tile-explore";

const worldCenter: Position = [0, 17];
const worldZoom = 0.55;

const styles: Partial<Record<MapStyle, string>> & { outdoors: string } = {
  outdoors: "https://tiles.openfreemap.org/styles/liberty",
  minimal: "https://tiles.openfreemap.org/styles/positron",
  night: "https://tiles.openfreemap.org/styles/dark",
  ...(process.env.NEXT_PUBLIC_TOPO_STYLE_URL ? { topographic: process.env.NEXT_PUBLIC_TOPO_STYLE_URL } : {}),
  ...(process.env.NEXT_PUBLIC_SATELLITE_STYLE_URL ? { satellite: process.env.NEXT_PUBLIC_SATELLITE_STYLE_URL } : {}),
};
export type MapProps = {
  center: Place | null;
  routes: Route[];
  active: string | null;
  waypoints: Place[];
  avoid: { place: Place; radius: number }[];
  finish: Place | null;
  highlight: Point | null;
  style: MapStyle;
  units: Units;
  onStyle: (value: MapStyle) => void;
  onRoute: (id: string) => void;
  onLocate: () => void;
  onPick: ((point: Position) => void) | null;
  pickLabel: string;
  onCancelPick: () => void;
  focus: number;
  features?: ExploreFeature[];
  selectedFeature?: string | null;
  onFeature?: (id: string) => void;
  onMapCenter?: (point: Position, fallback: ExploreFeature[]) => void;
};

const terrainURL = process.env.NEXT_PUBLIC_TERRAIN_TILEJSON;
const baseLayers = ["Trails", "Parks", "Cycling"] as const;
type BaseLayer = typeof baseLayers[number];

function addedLayers(map: MapInstance) {
  const layers = map.getStyle().layers;
  const vector = Object.entries(map.getStyle().sources).filter(([, source]) => source.type === "vector");
  const add = (name: BaseLayer, sourceLayer: "park" | "transportation") => {
    const layer = layers.find(item => "source-layer" in item && item["source-layer"] === sourceLayer);
    const source = layer && "source" in layer ? layer.source : undefined;
    if (typeof source !== "string" || !vector.some(([id]) => id === source)) return;
    const id = `highlight-${name}`;
    if (name === "Parks") map.addLayer({ id, type: "fill", source, "source-layer": "park", layout: { visibility: "none" }, paint: { "fill-color": "#498654", "fill-opacity": 0.28 } }, "avoid-fill");
    else map.addLayer({ id, type: "line", source, "source-layer": "transportation", layout: { visibility: "none" },
      filter: name === "Cycling" ? ["==", ["get", "subclass"], "cycleway"] : ["all", ["==", ["get", "class"], "path"], ["!=", ["get", "subclass"], "cycleway"]],
      paint: { "line-color": name === "Cycling" ? "#256fad" : "#887033", "line-width": 2.5, "line-opacity": 0.8 },
    }, "avoid-fill");
  };
  add("Parks", "park"); add("Trails", "transportation"); add("Cycling", "transportation");
}

const empty: FeatureCollection = { type: "FeatureCollection", features: [] };

function overlays(map: MapInstance) {
  if (map.getSource("routes")) return;
  for (const id of ["zones", "routes", "route-visuals", "markers", "distances", "highlight", "features"]) {
    map.addSource(id, { type: "geojson", data: empty });
  }
  map.addLayer({ id: "avoid-fill", type: "fill", source: "zones", paint: { "fill-color": "#c26e51", "fill-opacity": 0.22 } });
  map.addLayer({ id: "avoid-edge", type: "line", source: "zones", paint: { "line-color": "#ae5139", "line-width": 2, "line-dasharray": [2, 2] } });
  map.addLayer({ id: "route-outline", type: "line", source: "routes", layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-width": ["case", ["get", "active"], 12, 7], "line-color": ["case", ["get", "active"], "#fffef4", "#ffffff"], "line-opacity": 0.92 } });
  map.addLayer({ id: "route-lines", type: "line", source: "routes", layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-width": ["case", ["get", "active"], 7, 4], "line-color": ["get", "color"], "line-opacity": ["case", ["get", "active"], 1, 0.67] } });
  map.addLayer({ id: "route-visuals-line", type: "line", source: "route-visuals", layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-width": ["interpolate", ["linear"], ["zoom"], 8, 4, 15, 7], "line-color": ["get", "color"], "line-opacity": 0.98 } });
  map.addLayer({ id: "explore-dots", type: "circle", source: "features", paint: {
    "circle-radius": ["case", ["get", "selected"], 10, 6],
    "circle-color": ["match", ["get", "kind"], "Park", "#477951", "Cycling", "#386997", "Drinking water", "#29818b", "Viewpoint", "#996134", "#686394"],
    "circle-stroke-color": "#fbfff6", "circle-stroke-width": 2,
  } });
  map.addLayer({ id: "route-hit", type: "line", source: "routes", paint: { "line-width": 18, "line-opacity": 0 } });
  map.addLayer({ id: "distance-markers", type: "circle", source: "distances", paint: {
    "circle-radius": 10, "circle-color": "#f7faf2", "circle-stroke-width": 1.5, "circle-stroke-color": "#2e5d44",
  } });
  map.addLayer({ id: "distance-text", type: "symbol", source: "distances", layout: {
    "text-field": ["get", "label"], "text-size": 10, "text-allow-overlap": true,
  }, paint: { "text-color": "#224632" } });
  map.addLayer({ id: "place-halo", type: "circle", source: "markers", paint: {
    "circle-radius": ["case", ["==", ["get", "kind"], "start"], 19, 14],
    "circle-color": "#4b7655", "circle-opacity": 0.23, "circle-stroke-width": 1, "circle-stroke-color": "#ffffff", "circle-stroke-opacity": 0.5,
  } });
  map.addLayer({ id: "place-core", type: "circle", source: "markers", paint: {
    "circle-radius": ["case", ["==", ["get", "kind"], "start"], 8, 7],
    "circle-color": ["match", ["get", "kind"], "finish", "#b24832", "waypoint", "#ce952c", "#008579"],
    "circle-stroke-color": "#ffffff", "circle-stroke-width": 2.5,
  } });
  map.addLayer({ id: "profile-marker", type: "circle", source: "highlight", paint: { "circle-radius": 7, "circle-color": "#e4f28b", "circle-stroke-width": 3, "circle-stroke-color": "#285d43" } });
}

function setData(map: MapInstance, id: string, features: FeatureCollection["features"]) {
  (map.getSource(id) as GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features });
}

function marker(coordinates: Point, properties: Record<string, string> = {}): FeatureCollection["features"][number] {
  return { type: "Feature", geometry: { type: "Point", coordinates }, properties };
}

function update(map: MapInstance, props: MapProps, mode: RouteMode) {
  const active = props.routes.find(route => route.id === props.active);
  const sorted = [...props.routes].sort((a, b) => Number(a.id === props.active) - Number(b.id === props.active));
  setData(map, "routes", sorted.map(route => ({
    type: "Feature", properties: { id: route.id, active: route.id === props.active, color: route.id === props.active && mode === "surface" ? "#748185" : routeColors[props.routes.indexOf(route) % routeColors.length] },
    geometry: { type: "MultiLineString", coordinates: route.geometry },
  })));
  const spans = active ? routeSpans(active, mode) : [];
  setData(map, "route-visuals", spans.filter(span => span.geometry.length >= 2).map(span => ({
    type: "Feature", properties: { color: span.color, label: span.label },
    geometry: { type: "LineString", coordinates: span.geometry },
  })));
  setData(map, "features", (props.features ?? []).map(feature => ({
    type: "Feature", properties: { id: feature.id, kind: feature.kind, selected: feature.id === props.selectedFeature },
    geometry: { type: "Point", coordinates: feature.place.coordinates },
  })));
  const start = active?.geometry[0]?.[0] ?? props.center?.coordinates;
  const finish = active?.geometry.at(-1)?.at(-1) ?? props.finish?.coordinates;
  setData(map, "markers", [
    ...(start ? [marker(start, { kind: "start" })] : []),
    ...(finish && (!start || crowDistance(start, finish) > 25) ? [marker(finish, { kind: "finish" })] : []),
    ...props.waypoints.map(point => marker(point.coordinates, { kind: "waypoint", label: point.label })),
  ]);
  setData(map, "zones", props.avoid.map(({ place, radius }) => {
    const ring = Array.from({ length: 32 }, (_, index) => destination(place.coordinates, radius, -index * 11.25));
    const geometry: GeoGeometry = { type: "Polygon", coordinates: [[...ring, ring[0]]] };
    return { type: "Feature", properties: {}, geometry };
  }));
  const chosen = active ? elevationSamples(active.geometry) : [];
  const total = chosen.at(-1)?.meters ?? 0;
  const step = (props.units === "mi" ? KM_PER_MILE : 1) * 1000;
  const multiplier = Math.max(1, Math.ceil(total / step / 18));
  const routeMarkers: FeatureCollection["features"] = [];
  let next = step * multiplier;
  for (const sample of chosen) {
    if (sample.meters >= next) {
      routeMarkers.push(marker(sample.point, { label: String(Math.round(next / step)) }));
      next = step * multiplier * (Math.floor(sample.meters / (step * multiplier)) + 1);
    }
  }
  setData(map, "distances", routeMarkers);
  setData(map, "highlight", props.highlight ? [marker(props.highlight)] : []);
}

export default function RouteMap(props: MapProps) {
  const node = useRef<HTMLDivElement>(null);
  const instance = useRef<MapInstance | null>(null);
  const latest = useRef(props);
  const scaleControl = useRef<maplibregl.ScaleControl | null>(null);
  const currentStyle = useRef(props.style);
  const [status, setStatus] = useState("loading");
  const [zoom, setZoom] = useState(props.center ? 12.1 : worldZoom);
  const [full, setFull] = useState(false);
  const [layers, setLayers] = useState(false);
  const [retry, setRetry] = useState(0);
  const [activeLayers, setActiveLayers] = useState<BaseLayer[]>([]);
  const [availableLayers, setAvailableLayers] = useState<BaseLayer[]>([]);
  const [terrain, setTerrain] = useState(false);
  const layerRef = useRef(activeLayers);
  layerRef.current = activeLayers;
  const [requestedMode, setMode] = useState<RouteMode>("standard");
  const active = props.routes.find(route => route.id === props.active);
  const modes: RouteMode[] = active ? ["standard", ...(active.geometry.some(segment => segment.some(point => point[2] !== undefined)) ? ["gradient" as const] : []),
    ...(active.surfaceSections?.length ? ["surface" as const] : []), ...(active.workoutSections?.length ? ["workout" as const] : []), "direction", "repeat"] : ["standard"];
  const mode = modes.includes(requestedMode) ? requestedMode : "standard";
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const legend = active && mode !== "standard" ? [...new Map(routeSpans(active, mode).map(span => [span.label, span.color])).entries()] : [];
  latest.current = props;

  useEffect(() => {
    if (!node.current) return;
    let map: MapInstance;
    let loaded = false;
    let failed = false;
    try {
      map = new maplibregl.Map({
        container: node.current, style: styles[latest.current.style] ?? styles.outdoors, center: latest.current.center?.coordinates ?? worldCenter,
        zoom: latest.current.center ? 12.1 : worldZoom, minZoom: 0, maxZoom: 19, attributionControl: false, maxPitch: 0, dragRotate: false,
        touchPitch: false, canvasContextAttributes: { antialias: true },
      });
      map.touchZoomRotate.disableRotation();
      map.addControl(new maplibregl.AttributionControl({ compact: true }), "bottom-right");
      const scale = new maplibregl.ScaleControl({ maxWidth: 95, unit: latest.current.units === "mi" ? "imperial" : "metric" });
      map.addControl(scale, "bottom-left");
      scaleControl.current = scale;
    } catch {
      setStatus("error");
      return;
    }
    currentStyle.current = latest.current.style;
    instance.current = map;
    map.on("style.load", () => {
      loaded = true;
      overlays(map);
      addedLayers(map);
      const available = baseLayers.filter(name => map.getLayer(`highlight-${name}`));
      setAvailableLayers(available);
      setTerrain(false);
      for (const value of available) map.setLayoutProperty(`highlight-${value}`, "visibility", layerRef.current.includes(value) ? "visible" : "none");
      update(map, latest.current, modeRef.current);
      setStatus("ready");
    });
    map.on("error", () => {
      if (!loaded) {
        failed = true;
        setStatus("error");
      }
    });
    let reported = "";
    const reportCenter = () => {
      const center = map.getCenter().wrap();
      const callback = latest.current.onMapCenter;
      if (!callback || !map.areTilesLoaded()) return;
      const key = `${center.lng.toFixed(5)}:${center.lat.toFixed(5)}:${map.getZoom().toFixed(2)}:${currentStyle.current}`;
      if (key === reported) return;
      reported = key;
      callback([center.lng, center.lat], mappedFeatures(map, [center.lng, center.lat]));
    };
    map.on("moveend", () => {
      setZoom(map.getZoom());
      const center = map.getCenter().wrap();
      latest.current.onMapCenter?.([center.lng, center.lat], []);
      reported = "";
      reportCenter();
    });
    map.on("idle", reportCenter);
    map.on("click", event => {
      if (latest.current.onPick) {
        if (map.getZoom() < 8) {
          map.easeTo({ center: event.lngLat, zoom: Math.min(9, map.getZoom() + 4), duration: 380 });
          return;
        }
        latest.current.onPick([event.lngLat.wrap().lng, event.lngLat.lat]);
        return;
      }
      if (!map.getLayer("route-hit")) return;
      const feature = map.queryRenderedFeatures(event.point, { layers: ["explore-dots"] })[0];
      if (latest.current.onFeature && typeof feature?.properties?.id === "string") {
        latest.current.onFeature(feature.properties.id);
        return;
      }
      const waypoint = map.queryRenderedFeatures(event.point, { layers: ["place-core"] })[0];
      if (typeof waypoint?.properties?.label === "string") {
        new maplibregl.Popup({ closeButton: true }).setLngLat(event.lngLat).setText(waypoint.properties.label).addTo(map);
        return;
      }
      const hits = map.queryRenderedFeatures(event.point, { layers: ["route-hit"] });
      const hit = hits.find(feature => feature.properties?.id !== latest.current.active) ?? hits[0];
      if (typeof hit?.properties?.id === "string") latest.current.onRoute(hit.properties.id);
    });
    const resize = new ResizeObserver(() => map.resize());
    resize.observe(node.current);
    const timeout = window.setTimeout(() => { if (!loaded && !failed) setStatus("error"); }, 14000);
    return () => {
      resize.disconnect();
      window.clearTimeout(timeout);
      map.remove();
      instance.current = null;
    };
  }, [retry]);

  useEffect(() => {
    const map = instance.current;
    if (map && currentStyle.current !== props.style) {
      currentStyle.current = props.style;
      map.setTerrain(null); map.setMaxPitch(0);
      map.setStyle(styles[props.style] ?? styles.outdoors, { diff: false });
    }
  }, [props.style]);

  useEffect(() => {
    const map = instance.current;
    if (!map) return;
    if (map.getSource("routes")) update(map, latest.current, modeRef.current);
    map.getCanvas().style.cursor = latest.current.onPick ? "crosshair" : "";
  }, [props.routes, props.active, props.center, props.finish, props.waypoints, props.avoid, props.units, props.pickLabel, props.features, props.selectedFeature, mode]);

  useEffect(() => {
    const map = instance.current;
    if (map) setData(map, "highlight", props.highlight ? [marker(props.highlight)] : []);
  }, [props.highlight]);

  const { routes, center, focus, units } = props;
  useEffect(() => {
    const map = instance.current;
    if (!map) return;
    if (!routes.length) {
      map.easeTo({ center: center?.coordinates ?? worldCenter, zoom: center ? Math.max(map.getZoom(), 11.7) : worldZoom, duration: 650 });
      return;
    }
    const bounds = new maplibregl.LngLatBounds();
    for (const route of routes) for (const segment of route.geometry) for (const point of segment) {
      const anchor = center?.coordinates[0] ?? routes[0].geometry[0]?.[0]?.[0] ?? 0;
      const longitude = anchor + (((point[0] - anchor + 540) % 360) - 180);
      bounds.extend([longitude, point[1]]);
    }
    if (!bounds.isEmpty()) map.fitBounds(bounds, { padding: 64, duration: 700, maxZoom: 16 });
  }, [routes, center, focus, retry]);

  useEffect(() => {
    const map = instance.current;
    if (!map) return;
    for (const value of availableLayers) if (map.getLayer(`highlight-${value}`)) map.setLayoutProperty(`highlight-${value}`, "visibility", activeLayers.includes(value) ? "visible" : "none");
  }, [availableLayers, activeLayers]);

  function toggleTerrain() {
    const map = instance.current;
    if (!map || !terrainURL || !map.isStyleLoaded()) return;
    if (terrain) {
      map.setTerrain(null); map.setMaxPitch(0); map.easeTo({ pitch: 0, duration: 450 });
    } else {
      if (!map.getSource("wayform-dem")) map.addSource("wayform-dem", { type: "raster-dem", url: terrainURL, tileSize: 256 });
      map.setMaxPitch(60); map.setTerrain({ source: "wayform-dem", exaggeration: 1 }); map.easeTo({ pitch: 48, duration: 500 });
    }
    setTerrain(!terrain);
  }

  useEffect(() => {
    scaleControl.current?.setUnit(units === "mi" ? "imperial" : "metric");
  }, [units]);

  useEffect(() => {
    if (!full) return;
    const exit = (event: KeyboardEvent) => { if (event.key === "Escape") setFull(false); };
    window.addEventListener("keydown", exit);
    return () => window.removeEventListener("keydown", exit);
  }, [full]);
  return <div className={`map-frame ${full ? "map-full" : ""}`}>
    <div ref={node} className="map-canvas" aria-label="Interactive geographic map" />
    {status !== "error" && <div className="map-buttons">
      <button type="button" className="icon-button" aria-label={props.routes.length ? "Fit route to map" : "Use my location"} title={props.routes.length ? "Fit route to map" : "Use my location"} onClick={props.onLocate}><Crosshair size={18}/></button>
      <button type="button" className="icon-button" aria-label="Map styles" title="Map styles" aria-expanded={layers} onClick={() => setLayers(!layers)}><Layers3 size={18}/></button>
      <button type="button" className="icon-button" aria-label={full ? "Exit fullscreen map" : "Fullscreen map"} title={full ? "Exit fullscreen" : "Fullscreen"} onClick={() => setFull(!full)}>{full ? <Minimize size={17}/> : <Maximize size={17}/>}</button>
      <div className="zoom-buttons"><button type="button" className="icon-button" aria-label="Zoom in" onClick={() => instance.current?.zoomIn()}><Plus size={18}/></button><button type="button" className="icon-button" aria-label="Zoom out" onClick={() => instance.current?.zoomOut()}><Minus size={18}/></button></div>
    </div>}
    {layers && <div className="map-style-menu" aria-label="Available map styles">
      {Object.keys(styles).map(value => <button type="button" key={value} className={props.style === value ? "selected" : ""} onClick={() => { props.onStyle(value as MapStyle); setLayers(false); }}>{value}</button>)}
      {availableLayers.length > 0 && <div className="layer-menu-divider">{availableLayers.map(value => <button key={value} type="button" aria-pressed={activeLayers.includes(value)} className={activeLayers.includes(value) ? "selected" : ""} onClick={() => setActiveLayers(current => current.includes(value) ? current.filter(layer => layer !== value) : [...current, value])}>{value}</button>)}</div>}
      {terrainURL && <button type="button" aria-pressed={terrain} className={terrain ? "selected" : ""} onClick={toggleTerrain}>Terrain</button>}
    </div>}
    {modes.length > 1 && status === "ready" && <div className="map-route-mode">
      <label><span className="sr-only">Route visualization</span><select value={mode} onChange={event => setMode(event.target.value as RouteMode)}>{modes.map(value => <option key={value} value={value}>{mapModes[value]}</option>)}</select></label>
      {legend.length ? <ul aria-label="Route legend">{legend.map(([label, color]) => <li key={label}><i style={{ background: color }}/>{label}</li>)}</ul> : mode === "repeat" && <span>No repeated mapped edges</span>}
    </div>}
    {props.onPick && <div className="map-pick" role="status">{zoom < 8 ? "Zoom in to pick a point" : props.pickLabel}<button type="button" className="plain-icon" aria-label="Cancel map selection" onClick={props.onCancelPick}><X size={16}/></button></div>}
    {status === "loading" && <div className="map-feedback"><span className="spinner"/> Loading map…</div>}
    {status === "error" && <div className="map-feedback map-error">Map unavailable <button type="button" className="text-button" onClick={() => { setStatus("loading"); setRetry(retry + 1); }}>Retry</button></div>}
  </div>;
}
