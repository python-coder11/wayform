"use client";
import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, ChevronDown, CloudSun, MapPin, Search } from "lucide-react";
import type { Forecast } from "@/lib/conditions";
import { featureKinds, type ExploreFeature } from "@/lib/explore";
import type { Place, Position } from "@/lib/model";

function useRequest() {
  const request = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => () => request.current?.abort(), []);
  async function load<T>(url: string, payload: object, receive: (value: T) => void) {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true); setError("");
    try {
      const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload), signal: controller.signal });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Unable to load data.");
      if (!controller.signal.aborted) receive(body);
    } catch (error) {
      if (!controller.signal.aborted) setError(error instanceof Error ? error.message : "Unable to load data.");
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  function reset() {
    request.current?.abort(); setError(""); setBusy(false);
  }
  return { load, busy, error, reset };
}

export function ExploreFeatures({ area, features, fallback, select, current, loadFeatures, planVia }: {
  area: Position | null; features: ExploreFeature[]; fallback: ExploreFeature[]; select: (point: ExploreFeature) => void; current: ExploreFeature | null;
  loadFeatures: (features: ExploreFeature[]) => void; planVia: (place: Place) => void;
}) {
  const [kind, setKind] = useState("all");
  const [asOf, setAsOf] = useState<string | null>(null);
  const [searched, setSearched] = useState(false);
  const [usedTiles, setUsedTiles] = useState(false);
  const { load, busy, error } = useRequest();
  const options = features.filter(feature => kind === "all" || feature.kind === kind);
  return <section className="field-stack explore-features"><div><h2>Explore nearby features</h2><p className="muted">Search around the center of your map. Results depend on OpenStreetMap coverage.</p></div>
    <div className="button-row wrap"><button type="button" className="button secondary" disabled={busy || !area} onClick={() => {
      if (!area) return;
      setSearched(false);
      if (fallback.length) {
        loadFeatures(fallback); setUsedTiles(true); setAsOf(null); setSearched(true);
        return;
      }
      setUsedTiles(false);
      void load<{features: ExploreFeature[]; asOf: string | null}>("/api/explore", { coordinates: area }, value => {
        loadFeatures(value.features); setAsOf(value.asOf); setSearched(true);
      });
    }}><Search size={16}/> {busy ? "Searching the map…" : "Search this map area"}</button>
    {features.length > 0 && <label className="select-inline"><span className="sr-only">Filter features</span><select value={kind} onChange={event => setKind(event.target.value)}><option value="all">All feature types</option>{featureKinds.filter(kind => features.some(feature => feature.kind === kind)).map(kind => <option key={kind}>{kind}</option>)}</select></label>}</div>
    {error && <p className="inline-error" role="alert">{error}</p>}
    {searched && !features.length && <p className="muted">No matching features here. Pan to another area and search again.</p>}
    {current && <div className="request-preview"><strong>{current.place.label}</strong><p className="muted">{current.kind} · mapped location or approximate center</p><button type="button" className="button primary" onClick={() => planVia(current.place)}>Plan a route through here <ArrowUpRight size={16}/></button></div>}
    {options.length > 0 && <ul className="explore-list">{options.map(feature => <li key={feature.id}><button type="button" aria-pressed={feature.id === current?.id} onClick={() => select(feature)}><MapPin size={15}/><span>{feature.place.label}<small>{feature.kind}</small></span></button></li>)}</ul>}
    {usedTiles && <p className="muted">Visible OpenStreetMap features via OpenFreeMap. Zoom in for more detail. Confirm public access locally.</p>}
    {asOf && <p className="muted">OpenStreetMap data via Overpass · {new Date(asOf).toLocaleString()} · Public access should be checked locally.</p>}
  </section>;
}

export function Conditions({ start }: { start: Place }) {
  const [time, setTime] = useState("");
  const [forecast, setForecast] = useState<Forecast | null>(null);
  const { load, busy, error, reset } = useRequest();
  const update = () => {
    setForecast(null);
    const at = time ? new Date(time) : new Date();
    if (!Number.isFinite(at.getTime())) return;
    void load<{ forecast: Forecast }>("/api/conditions", { coordinates: start.coordinates, at: at.toISOString() }, value => setForecast(value.forecast));
  };
  return <details className="stage-disclosure"><summary><CloudSun size={17}/> Conditions at start <ChevronDown size={16}/></summary><div className="field-stack">
    <p className="muted">Hourly US forecasts for {start.label}. The time picker uses your device’s time zone.</p>
    <label className="field"><span>Planned start time</span><input type="datetime-local" value={time} onChange={event => { setTime(event.target.value); setForecast(null); reset(); }}/></label>
    <button type="button" className="button secondary" onClick={update} disabled={busy}>{busy ? "Checking forecast…" : time ? "Check planned conditions" : "Check current hour"}</button>
    {error && <p className="inline-error" role="alert">{error}</p>}
    {forecast && <div className="request-preview"><strong>{forecast.temperature === null ? "" : `${forecast.temperature}°${forecast.unit} · `}{forecast.sky}</strong>
      <p className="muted">{[forecast.wind && `Wind ${forecast.wind}`, forecast.precipitation !== null && `${forecast.precipitation}% precipitation`, forecast.daylight !== null && (forecast.daylight ? "Daylight" : "Nighttime")].filter(Boolean).join(" · ")}</p>
      <p className="muted">{forecast.source} · valid {new Date(forecast.starts).toLocaleString()} · {forecast.issued ? `updated ${new Date(forecast.issued).toLocaleString()}` : "update time unavailable"}. Conditions can change.</p></div>}
  </div></details>;
}
