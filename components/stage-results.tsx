"use client";
import { Check, ChevronDown, Redo2, RefreshCw, Star, Undo2 } from "lucide-react";
import { formatDistance, formatHeight, formatTime, type Route, type Units } from "@/lib/model";
import { refinementActions, routePins, surfaceSummary, type Refinement } from "@/lib/refinements";

export function RouteComparison({ routes, active, select, units }: { routes: Route[]; active: string; select: (route: Route) => void; units: Units }) {
  return <div className="comparison-scroll" tabIndex={0} aria-label="Compare routes side by side">
    <table className="comparison-table"><thead><tr><th scope="col">Route</th>{routes.map((route, index) => <th scope="col" key={route.id}><button type="button" aria-pressed={active === route.id} onClick={() => select(route)}><span className="route-number">{index + 1}</span>{route.recommendation ?? `Route ${index + 1}`}</button></th>)}</tr></thead>
      <tbody>
        {([
          ["Distance", (route: Route) => formatDistance(route.meters, units)],
          ["Est. time", (route: Route) => formatTime(route.seconds)],
          ["Climb", (route: Route) => formatHeight(route.ascent, units)],
          ["Match", (route: Route) => route.score === null ? "—" : `${route.score}%`],
          ["Data confidence", (route: Route) => route.dataConfidence === undefined ? route.confidence ?? "—" : `${route.dataConfidence}% · ${route.confidence}`],
          ["Est. repetition", (route: Route) => route.repeatPercent === undefined ? "Unknown" : `${route.repeatPercent}%`],
          ["Surface", (route: Route) => surfaceSummary(route, units) || "Unknown"],
          ["Advantages", (route: Route) => route.categories?.join(" · ") || [...route.factors].sort((a, b) => b.score - a.score)[0]?.detail || "—"],
          ["Compromise", (route: Route) => [...route.factors].sort((a, b) => a.score - b.score).find(factor => factor.score < 85)?.detail ?? route.limitations[0] ?? "—"],
        ] as const).map(([label, project]) => <tr key={label}><th scope="row">{label}</th>{routes.map(route => <td className={active === route.id ? "comparison-active" : ""} key={route.id}>{project(route)}</td>)}</tr>)}
      </tbody>
    </table>
  </div>;
}

export function Refinements({ route, busy, change, waypoint, undo, redo, canUndo, canRedo }: {
  route: Route; busy: boolean; change: (action: Refinement) => void; waypoint: (kind: "waypoint" | "avoid") => void;
  undo: () => void; redo: () => void; canUndo: boolean; canRedo: boolean;
}) {
  if (route.source === "gpx") return null;
  return <details className="stage-disclosure refinements"><summary><RefreshCw size={16}/> Refine this route <ChevronDown size={16}/></summary><div className="field-stack">
    <div className="chips">
      {refinementActions.filter(([action]) => action !== "half" || routePins(route).length > 0).map(([action, label]) => <button type="button" key={action} onClick={() => change(action)} disabled={busy}>{action === "half" ? "Anchor the first half" : label}</button>)}
      {route.plan.shape !== "eight" && route.plan.waypoints.length < 4 && <button type="button" onClick={() => waypoint("waypoint")} disabled={busy}>Include a map point</button>}
      {route.plan.avoid.length < 3 && <button type="button" onClick={() => waypoint("avoid")} disabled={busy}>Avoid a map point</button>}
    </div>
    <p className="muted">Anchored refinements check that most of the first half stays in place and the second half changes. Some sections between anchors may move.</p>
    <div className="button-row"><button type="button" className="button secondary" onClick={undo} disabled={busy || !canUndo}><Undo2 size={16}/> Undo</button><button type="button" className="button secondary" onClick={redo} disabled={busy || !canRedo}><Redo2 size={16}/> Redo</button></div>
  </div></details>;
}

export function RouteMemory({ route, save }: { route: Route; save: (value: NonNullable<Route["memory"]>) => void }) {
  const memory = route.memory ?? {};
  const update = (value: Route["memory"]) => save({ ...memory, ...value });
  return <details className="stage-disclosure"><summary><Star size={17}/> Private route notes <ChevronDown size={16}/></summary><div className="field-stack">
    <div className="button-row wrap"><button type="button" className="button secondary" aria-pressed={!!memory.favorite} onClick={() => update({ favorite: !memory.favorite })}><Star size={16} fill={memory.favorite ? "currentColor" : "none"}/> Favorite</button>
      <button type="button" className="button secondary" aria-pressed={!!memory.completed} onClick={() => update({ completed: !memory.completed })}><Check size={16}/> Completed</button></div>
    <div className="two-fields"><label className="field"><span>Collection</span><input value={memory.collection ?? ""} maxLength={60} placeholder="Weekend loops" onChange={event => update({ collection: event.target.value })}/></label>
      {memory.completed && <label className="field"><span>Rating</span><select value={memory.rating ?? 0} onChange={event => update({ rating: Number(event.target.value), ratedAt: new Date().toISOString() })}><option value={0}>Unrated</option>{[1,2,3,4,5].map(rating => <option key={rating} value={rating}>{rating} / 5</option>)}</select></label>}</div>
    <label className="field"><span>Private notes</span><textarea rows={3} maxLength={800} value={memory.notes ?? ""} onChange={event => update({ notes: event.target.value })}/></label>
    <p className="muted">Stored on this device with the route.</p>
  </div></details>;
}
