"use client";

import { useId, useMemo } from "react";
import { Area, AreaChart, CartesianGrid, Tooltip, XAxis, YAxis, ResponsiveContainer } from "recharts";
import { ArrowDownRight, ArrowLeftRight, ArrowUpRight, Bookmark, Check, ChevronDown, Clock3, Copy, Download, Flag, Info, MapPin, Pencil, Route as RouteIcon, Share2, SlidersHorizontal } from "lucide-react";
import { activities, elevationSamples, formatDistance, formatHeight, formatTime, inUnits, shapes, type Point, type Route, type Units } from "@/lib/model";
import { workoutColors } from "@/lib/route-intelligence";
import { routeColors } from "@/lib/map-visuals";
import { activityIcons } from "./icons";

export function RouteStats({ route, units }: { route: Route; units: Units }) {
  const stats = [
    ["Distance", formatDistance(route.meters, units), RouteIcon],
    ["Time est.", formatTime(route.seconds), Clock3],
    ["Climb", formatHeight(route.ascent, units), ArrowUpRight],
    ["Descent", formatHeight(route.descent, units), ArrowDownRight],
  ] as const;
  return <dl className="route-stats">{stats.map(([label, value, Icon]) => <div key={label}><dt><Icon size={15}/>{label}</dt><dd>{value}</dd></div>)}</dl>;
}

function ElevationChart({ route, units, onHover, color }: { route: Route; units: Units; onHover: (point: Point | null) => void; color?: string }) {
  const fillId = useId();
  const data = useMemo(() => {
    let offset = 0;
    return route.geometry.flatMap(segment => {
      const samples = elevationSamples([segment]);
      const stride = Math.max(1, Math.ceil(samples.length / 450));
      const values = samples.flatMap((sample, index) => index % stride === 0 || index === samples.length - 1 ? [{
        distance: inUnits((sample.meters + offset) / 1000, units),
        elevation: sample.elevation === null ? null : units === "mi" ? sample.elevation * 3.28084 : sample.elevation,
        point: sample.point,
      }] : []);
      offset += samples.at(-1)?.meters ?? 0;
      // Maintain gaps between separate tracks, including when distance coordinates coincide.
      return [...values, { distance: inUnits(offset / 1000, units), elevation: null, point: null }];
    });
  }, [route.geometry, units]);

  if (!data.some(sample => sample.elevation !== null)) return <p className="muted">Elevation samples are unavailable for this route.</p>;
  const unit = units === "mi" ? "ft" : "m";
  return <div className="chart" aria-label="Elevation profile by distance">
    <ResponsiveContainer width="100%" height={132} initialDimension={{ width: 420, height: 132 }}>
      <AreaChart data={data} margin={{ top: 10, right: 12, left: -12, bottom: 6 }} onMouseLeave={() => onHover(null)}
        onMouseMove={state => {
          const index = state.activeTooltipIndex;
          if (index !== undefined) onHover(data[Number(index)]?.point ?? null);
        }}>
        <defs><linearGradient id={fillId} x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor={color ?? "var(--map-route)"} stopOpacity={.27}/><stop offset="100%" stopColor={color ?? "var(--map-route)"} stopOpacity={.04}/></linearGradient></defs>
        <CartesianGrid stroke="var(--line)" strokeDasharray="3 4" vertical={false}/>
        <XAxis type="number" dataKey="distance" domain={[0, "dataMax"]} tickFormatter={value => `${Number(value).toFixed(1)} ${units}`} tick={{ fontSize: 10, fill: "var(--soft)" }} axisLine={false} tickLine={false} minTickGap={30}/>
        <YAxis domain={["auto", "auto"]} tickFormatter={value => Math.round(value).toString()} tick={{ fontSize: 10, fill: "var(--soft)" }} axisLine={false} tickLine={false} width={48}/>
        <Tooltip labelFormatter={value => `${Number(value).toFixed(1)} ${units}`} formatter={value => typeof value === "number" ? [`${Math.round(value)} ${unit}`, "Elevation"] : ["Unknown", "Elevation"]}/>
        <Area type="linear" dataKey="elevation" stroke={color ?? "var(--map-route)"} strokeWidth={2} fill={`url(#${fillId})`} isAnimationActive={false}/>
      </AreaChart>
    </ResponsiveContainer>
  </div>;
}

function Trace({ route }: { route: Route }) {
  const paths = useMemo(() => {
    const origin = route.geometry[0]?.[0];
    if (!origin) return [];
    const scale = Math.max(.02, Math.cos(origin[1] * Math.PI / 180));
    const lines = route.geometry.map(segment => segment.filter((_, i) => i === segment.length - 1 || i % Math.max(1, Math.ceil(segment.length / 180)) === 0)
      .map(([lon, lat]) => [(((lon - origin[0] + 540) % 360) - 180) * scale, origin[1] - lat]));
    let lowX = Infinity, highX = -Infinity, lowY = Infinity, highY = -Infinity;
    for (const line of lines) for (const [x, y] of line) {
      lowX = Math.min(lowX, x); highX = Math.max(highX, x); lowY = Math.min(lowY, y); highY = Math.max(highY, y);
    }
    const ratio = Math.min(60 / (highX - lowX || Number.EPSILON), 34 / (highY - lowY || Number.EPSILON));
    const padX = (68 - (highX - lowX) * ratio) / 2;
    const padY = (42 - (highY - lowY) * ratio) / 2;
    return lines.map(line => line.map(([x, y], i) => `${i ? "L" : "M"}${((x - lowX) * ratio + padX).toFixed(1)},${((y - lowY) * ratio + padY).toFixed(1)}`).join(" "));
  }, [route.geometry]);
  return <svg viewBox="0 0 68 42" aria-hidden="true">{paths.map((path, index) => <path key={index} d={path} fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round"/>)}</svg>;
}

export function RouteChoice({ route, index, units, selected, onClick }: {
  route: Route; index: number; units: Units; selected: boolean; onClick: () => void;
}) {
  return <button type="button" aria-pressed={selected} className="route-choice" onClick={onClick} style={{ "--route-color": routeColors[index % routeColors.length] } as React.CSSProperties}>
    <span className="route-choice-trace"><Trace route={route}/></span>
    <span className="route-choice-label"><strong>{route.recommendation || `Route ${index + 1}`}</strong><small>{formatDistance(route.meters, units)} · {formatTime(route.seconds)}</small></span>
  </button>;
}

export function RouteListItem({ route, units, onClick }: { route: Route; units: Units; onClick: () => void }) {
  const Icon = route.source === "gpx" ? RouteIcon : activityIcons[route.plan.activity];
  return <button type="button" className="route-list-item" onClick={onClick}>
    <span className="route-list-icon"><Icon size={19}/></span>
    <span><strong>{route.name}</strong><small>{formatDistance(route.meters, units)} · {route.source === "gpx" ? "GPX track" : activities[route.plan.activity].label}</small></span>
    <ArrowUpRight size={17} className="route-list-arrow"/>
  </button>;
}

function SurfaceBreakdown({ route, units }: { route: Route; units: Units }) {
  if (!route.surfaces.length) return <p className="muted">Surface information is unavailable for this route.</p>;
  const totals = new Map<string, number>();
  for (const entry of route.surfaces) totals.set(entry.name, (totals.get(entry.name) ?? 0) + entry.meters);
  const found = [...totals.values()].reduce((sum, value) => sum + value, 0);
  if (route.meters - found > 1) totals.set("Unknown", (totals.get("Unknown") ?? 0) + route.meters - found);
  const sorted = [...totals].sort((a, b) => b[1] - a[1]);
  const palette = ["#426c52", "#74916d", "#a4b082", "#b49a6f", "#c6b799", "#819b99"];
  return <><div className="surface-bar" aria-hidden="true">{sorted.map(([label, length], index) => <div key={label} style={{ flex: length, background: label === "Unknown" ? "var(--line)" : palette[index % palette.length] }}/>)}</div>
    <ul className="surface-legend">{sorted.map(([label, length], index) => <li key={label}><span style={{ background: label === "Unknown" ? "var(--line)" : palette[index % palette.length] }}/>{label}<strong>{formatDistance(length, units)}</strong></li>)}</ul></>;
}

type DetailActions = {
  save: () => void; rename: () => void; duplicate: () => void; edit: () => void;
  exportFile: () => void; share: () => void; reverse: () => void;
};

export function RouteDetail({ route, units, saved, onHover, actions, color }: {
  route: Route; units: Units; saved: boolean; color: string; onHover: (point: Point | null) => void; actions: DetailActions;
}) {
  return <article className="route-detail" style={{ "--route-color": color } as React.CSSProperties}>
    <div className="route-header">
    <p className="route-tag"><i/>{route.source === "gpx" ? "Imported track" : `${activities[route.plan.activity].label} · ${route.shape === "import" ? "Track" : shapes[route.shape]}`}</p>
    <div className="route-title"><h1>{route.name}</h1>{route.score !== null && <span className="score" aria-label={`${route.score}% match`}><strong>{route.score}%</strong><small>match</small></span>}</div>
    <RouteStats route={route} units={units}/>
    </div>
    <div className="detail-actions">
      <button type="button" className="button primary" onClick={actions.save} disabled={saved}>{saved ? <Check size={16}/> : <Bookmark size={16}/>} {saved ? "Saved" : "Save route"}</button>
      <button type="button" className="button secondary" onClick={actions.edit}><SlidersHorizontal size={16}/> Edit route</button>
      <button type="button" className="button secondary" onClick={actions.exportFile}><Download size={16}/> Export GPX</button>
      <button type="button" className="button secondary" onClick={actions.share}><Share2 size={16}/> Share</button>
    </div>
    <section className="detail-section elevation-panel"><h2>Elevation</h2><ElevationChart route={route} units={units} onHover={onHover} color={color}/></section>
    <div className="route-ends">
      <div><MapPin size={17}/><span><small>{route.plan.end?.label && (route.shape === "point" || route.shape === "import") ? "Start" : "Start and finish"}</small>{route.plan.start.label}</span></div>
      {route.plan.end?.label && (route.shape === "point" || route.shape === "import") && <div><Flag size={17}/><span><small>Finish</small>{route.plan.end.label}</span></div>}
    </div>
    {route.workoutSections?.length ? <section className="detail-section"><h2>Workout segments</h2><p className="muted">Select Workout in the map visualization menu to match these colors. Road crossings and stops are unverified.</p>
      {route.workoutSections.map((part, index) => <details className="stage-disclosure" key={index}><summary><i className="segment-dot" style={{background: workoutColors[part.kind]}}/>{part.kind} · {formatDistance(part.meters, units)}</summary><div className="field-stack">
        <p className="muted">Gain {formatHeight(part.gain, units)} · Loss {formatHeight(part.loss, units)} · {part.surface ?? "Surface unknown"}</p>
        <p className="muted">{part.maneuvers === null ? "Navigation maneuvers unknown" : `${part.maneuvers} navigation maneuver(s)`}{part.goal ? ` · ${part.goal} suitability ${part.suitability === null ? "unknown" : `${part.suitability}% (estimated)`}` : ""}</p>
        <ElevationChart route={{...route, geometry: [part.geometry]}} units={units} onHover={onHover} color={workoutColors[part.kind]}/>
      </div></details>)}
    </section> : null}
    <details className="stage-disclosure"><summary>Surface breakdown <ChevronDown size={16}/></summary><div className="field-stack"><SurfaceBreakdown route={route} units={units}/></div></details>
    {route.factors.length > 0 && <details className="stage-disclosure"><summary>Why this route <ChevronDown size={16}/></summary><div className="field-stack"><p className="muted">Data confidence is {route.dataConfidence === undefined ? route.confidence : `${route.dataConfidence}% (${route.confidence})`}. The match weights the measured factors below.</p><ul className="factor-list">{route.factors.map(factor => <li key={factor.label}><div><strong>{factor.label}</strong><small>{factor.evidence === "estimated" ? "Estimate · " : factor.evidence === "measured" ? "Mapped · " : ""}{factor.detail}</small></div><span>{factor.score}%</span></li>)}</ul></div></details>}
    <details className="stage-disclosure"><summary>Conditions and data <ChevronDown size={16}/></summary><div className="field-stack"><div className="notice"><Info size={18}/><div>Check local conditions, closures, and public access before setting out. Routing data can be out of date.</div></div>
      {!!route.trailDifficulty?.length && <p className="muted">{route.trailDifficulty[0].scale} tags along some sections: {route.trailDifficulty.map(item => item.level).join(", ")}. Untagged sections are unverified.</p>}
      {route.transportEstimate && <p className="muted">Time estimate uses {route.transportEstimate}. It excludes stops.</p>}
      {route.limitations.length > 0 && <ul className="limitations">{route.limitations.map((limit, index) => <li key={index}>{limit}</li>)}</ul>}
    </div></details>
    <div className="button-row wrap"><button type="button" className="button secondary" onClick={actions.rename}><Pencil size={15}/> Rename</button><button type="button" className="button secondary" onClick={actions.duplicate}><Copy size={15}/> Duplicate</button>{route.shape === "point" && route.source !== "gpx" && <button type="button" className="button secondary" onClick={actions.reverse}><ArrowLeftRight size={15}/> Reverse directions</button>}</div>
  </article>;
}
