"use client";

import { useEffect, useRef, useState } from "react";
import maplibregl, { type GeoJSONSource, type Map as MapInstance } from "maplibre-gl";
import type { FeatureCollection, Geometry as GeoGeometry } from "geojson";
import { Crosshair, Layers3, Maximize, Minimize, Minus, Plus } from "lucide-react";
import { crowDistance, destination, elevationSamples, KM_PER_MILE, type Place, type Point, type Position, type Route, type Units } from "@/lib/model";
import type { MapStyle } from "@/lib/storage";

const styles: Record<MapStyle, string> = {
  outdoors: "https://tiles.openfreemap.org/styles/liberty",
  minimal: "https://tiles.openfreemap.org/styles/positron",
  night: "https://tiles.openfreemap.org/styles/dark",
};
export type MapProps = {
  center: Place;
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
  focus: number;
};

const empty: FeatureCollection = { type: "FeatureCollection", features: [] };

function overlays(map: MapInstance) {
  if (map.getSource("routes")) return;
  for (const id of ["zones", "routes", "markers", "distances", "highlight"]) {
    map.addSource(id, { type: "geojson", data: empty });
  }
  map.addLayer({ id: "avoid-fill", type: "fill", source: "zones", paint: { "fill-color": "#c26e51", "fill-opacity": 0.22 } });
  map.addLayer({ id: "avoid-edge", type: "line", source: "zones", paint: { "line-color": "#ae5139", "line-width": 2, "line-dasharray": [2, 2] } });
  map.addLayer({ id: "route-outline", type: "line", source: "routes", layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-width": ["case", ["get", "active"], 10, 7], "line-color": ["case", ["get", "active"], "#f9fbed", "#ffffff"], "line-opacity": 0.95 } });
  map.addLayer({ id: "route-lines", type: "line", source: "routes", layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-width": ["case", ["get", "active"], 6, 4], "line-color": ["case", ["get", "active"], "#285d43", "#748f7e"], "line-opacity": 0.98 } });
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
    "circle-color": ["match", ["get", "kind"], "finish", "#b85b3b", "waypoint", "#cba246", "#2b6045"],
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

function update(map: MapInstance, props: MapProps) {
  const active = props.routes.find(route => route.id === props.active);
  const sorted = [...props.routes].sort((a, b) => Number(a.id === props.active) - Number(b.id === props.active));
  setData(map, "routes", sorted.map(route => ({
    type: "Feature", properties: { id: route.id, active: route.id === props.active },
    geometry: { type: "MultiLineString", coordinates: route.geometry },
  })));
  const start = active?.geometry[0]?.[0] ?? props.center.coordinates;
  const finish = active?.geometry.at(-1)?.at(-1) ?? props.finish?.coordinates;
  setData(map, "markers", [
    marker(start, { kind: "start" }),
    ...(finish && crowDistance(start, finish) > 25 ? [marker(finish, { kind: "finish" })] : []),
    ...props.waypoints.map(point => marker(point.coordinates, { kind: "waypoint" })),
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
  const [full, setFull] = useState(false);
  const [layers, setLayers] = useState(false);
  const [retry, setRetry] = useState(0);
  latest.current = props;

  useEffect(() => {
    if (!node.current) return;
    let map: MapInstance;
    let loaded = false;
    let failed = false;
    try {
      map = new maplibregl.Map({
        container: node.current, style: styles[latest.current.style], center: latest.current.center.coordinates,
        zoom: 12.1, minZoom: 2, maxZoom: 19, attributionControl: false, maxPitch: 0, dragRotate: false,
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
      update(map, latest.current);
      setStatus("ready");
    });
    map.on("error", () => {
      if (!loaded) {
        failed = true;
        setStatus("error");
      }
    });
    map.on("click", event => {
      if (latest.current.onPick) {
        latest.current.onPick([event.lngLat.wrap().lng, event.lngLat.lat]);
        return;
      }
      if (!map.getLayer("route-hit")) return;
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
      map.setStyle(styles[props.style], { diff: false });
    }
  }, [props.style]);

  useEffect(() => {
    const map = instance.current;
    if (!map) return;
    if (map.getSource("routes")) update(map, latest.current);
    map.getCanvas().style.cursor = latest.current.onPick ? "crosshair" : "";
  }, [props.routes, props.active, props.center, props.finish, props.waypoints, props.avoid, props.units, props.pickLabel]);

  useEffect(() => {
    const map = instance.current;
    if (map) setData(map, "highlight", props.highlight ? [marker(props.highlight)] : []);
  }, [props.highlight]);

  const { routes, center, focus, units } = props;
  useEffect(() => {
    const map = instance.current;
    if (!map) return;
    if (!routes.length) {
      map.easeTo({ center: center.coordinates, zoom: Math.max(map.getZoom(), 11.7), duration: 650 });
      return;
    }
    const bounds = new maplibregl.LngLatBounds();
    for (const route of routes) for (const segment of route.geometry) for (const point of segment) {
      const longitude = center.coordinates[0] + (((point[0] - center.coordinates[0] + 540) % 360) - 180);
      bounds.extend([longitude, point[1]]);
    }
    if (!bounds.isEmpty()) map.fitBounds(bounds, { padding: 64, duration: 700, maxZoom: 16 });
  }, [routes, center, focus, retry]);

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
      <button type="button" className="icon-button" aria-label="Use my location" title="Use my location" onClick={props.onLocate}><Crosshair size={18}/></button>
      <button type="button" className="icon-button" aria-label="Map styles" title="Map styles" aria-expanded={layers} onClick={() => setLayers(!layers)}><Layers3 size={18}/></button>
      <button type="button" className="icon-button" aria-label={full ? "Exit fullscreen map" : "Fullscreen map"} title={full ? "Exit fullscreen" : "Fullscreen"} onClick={() => setFull(!full)}>{full ? <Minimize size={17}/> : <Maximize size={17}/>}</button>
      <div className="zoom-buttons"><button type="button" className="icon-button" aria-label="Zoom in" onClick={() => instance.current?.zoomIn()}><Plus size={18}/></button><button type="button" className="icon-button" aria-label="Zoom out" onClick={() => instance.current?.zoomOut()}><Minus size={18}/></button></div>
    </div>}
    {layers && <div className="map-style-menu" aria-label="Available map styles">
      {Object.keys(styles).map(value => <button type="button" key={value} className={props.style === value ? "selected" : ""} onClick={() => { props.onStyle(value as MapStyle); setLayers(false); }}>{value}</button>)}
    </div>}
    {props.onPick && <div className="map-pick" role="status">{props.pickLabel} · click or tap the map</div>}
    {status === "loading" && <div className="map-feedback"><span className="spinner"/> Loading map…</div>}
    {status === "error" && <div className="map-feedback map-error">Map unavailable <button type="button" className="text-button" onClick={() => { setStatus("loading"); setRetry(retry + 1); }}>Retry</button></div>}
  </div>;
}
