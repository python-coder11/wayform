"use client";

import { useRef, useState } from "react";
import { Check, MapPin, Search, X } from "lucide-react";
import { positionSchema, type Place } from "@/lib/model";

export default function PlaceSearch({ label, current, onSelect, compact = false }: {
  label: string; current?: Place | null; onSelect: (place: Place) => void; compact?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [places, setPlaces] = useState<Place[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const canSearch = query.trim().length >= 2;

  async function search(event: React.FormEvent) {
    event.preventDefault();
    if (!canSearch || busy) return;
    setError("");
    setPlaces(null);
    const coordinates = /^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/.exec(query);
    if (coordinates) {
      const parsed = positionSchema.safeParse([Number(coordinates[2]), Number(coordinates[1])]);
      if (!parsed.success) {
        setError("Enter a latitude between −90 and 90 and a longitude between −180 and 180.");
        return;
      }
      setPlaces([{ label: `${parsed.data[1].toFixed(5)}, ${parsed.data[0].toFixed(5)}`, coordinates: parsed.data }]);
      return;
    }
    const request = new AbortController();
    controller.current = request;
    setBusy(true);
    try {
      const response = await fetch("/api/places", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query }), signal: request.signal,
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Search failed.");
      setPlaces(body.places);
    } catch (error) {
      if (!request.signal.aborted) setError(error instanceof Error ? error.message : "Search failed. Try again.");
    } finally {
      if (!request.signal.aborted) setBusy(false);
    }
  }

  return <div className={`place-search ${compact ? "compact-search" : ""}`}>
    <form className="search-form" onSubmit={search} role="search" aria-label={label}>
      <Search size={17} aria-hidden="true"/>
      <input aria-label={label} placeholder="Search a place or address" value={query} onChange={event => {
        controller.current?.abort();
        setBusy(false); setQuery(event.target.value); setPlaces(null); setError("");
      }} maxLength={120}/>
      {query && <button type="button" className="plain-icon" aria-label="Clear search" onClick={() => {
        controller.current?.abort(); setQuery(""); setPlaces(null); setError(""); setBusy(false);
      }}><X size={15}/></button>}
      <button className="search-submit" type="submit" disabled={!canSearch || busy} aria-label={`Search for ${label.toLowerCase()}`}>{busy ? "Searching…" : "Search"}</button>
    </form>
    {error && <p className="inline-error" role="alert">{error}</p>}
    {places && (places.length ? <ul className="search-results" aria-label="Search results">{places.map(place =>
      <li key={`${place.label}${place.coordinates.join(",")}`}><button type="button" onClick={() => { onSelect(place); setPlaces(null); setQuery(""); }}><MapPin size={15}/>{place.label}</button></li>
    )}</ul> : <p className="muted" role="status">No places found. Try a nearby town or enter latitude, longitude.</p>)}
    {current && !compact && <div className="current-place"><MapPin size={16}/><span>{current.label}</span><Check size={16} aria-label="Selected"/></div>}
  </div>;
}
