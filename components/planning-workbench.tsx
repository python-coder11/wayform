"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Bookmark, ChevronDown, Crosshair, Flag, LocateFixed, MapPin, Route as RouteIcon, SlidersHorizontal, Timer, X } from "lucide-react";
import { activities, formatDistance, formatTime, inKm, inUnits, shapes, type DraftPlan, type Place, type Plan } from "@/lib/model";
import { ShapeTrace } from "./icons";
import PlaceSearch from "./place-search";
import { LanguagePlanner, PriorityEditor, WorkoutBuilder } from "./stage-planner";
import { ActivityChoices, PlanFields, type FieldsProps } from "./wizard";
import { Conditions } from "./stage-context";

const stages = ["Start", "Activity", "Route", "Details"] as const;
export type Stage = 0 | 1 | 2 | 3;

export function StartPicker({ fields, choose, open, clear }: {
  fields: FieldsProps; choose: (place: Place) => void; open?: boolean; clear?: () => void;
}) {
  const picked = fields.plan.start;
  const locations = [...fields.starts, ...fields.recentPlaces].filter((place, index, all) =>
    all.findIndex(item => item.coordinates[0] === place.coordinates[0] && item.coordinates[1] === place.coordinates[1]) === index
    && (!picked || place.coordinates.some((value, axis) => value !== picked.coordinates[axis]))).slice(0, 4);
  return <div className="start-picker">
    {picked && <div className="picked-start"><span className="location-symbol"><MapPin size={17}/></span><div><small>Starting point</small><strong>{picked.label}</strong></div>
      {clear && <button type="button" className="plain-icon" aria-label="Clear starting point" title="Clear starting point" onClick={clear}><X size={18}/></button>}</div>}
    {(!picked || open) && <PlaceSearch label="Starting location" onSelect={choose}/>}
    <div className="start-actions">
      <button type="button" className="start-action" onClick={fields.onLocate}><LocateFixed size={18}/> Use my location</button>
      <button type="button" className="start-action" aria-pressed={fields.pick === "start"} onClick={() => fields.onPick("start")}><Crosshair size={18}/> Pick on map</button>
      {picked && <button type="button" className="start-action" onClick={fields.onSaveStart}><Bookmark size={17}/> Save start</button>}
    </div>
    {locations.length > 0 && <div className="recent-places"><h3>Recent and saved</h3>{locations.map(place => <button type="button" className="revisit" key={place.coordinates.join(",")} onClick={() => choose(place)}><MapPin size={15}/><span>{place.label}</span><ArrowRight size={15}/></button>)}</div>}
  </div>;
}

function RouteControls({ fields }: { fields: FieldsProps }) {
  const { plan, update, units } = fields;
  const [byTime, setByTime] = useState(false);
  const speed = activities[plan.activity].kmh;
  const value = byTime ? (plan.km ? Math.round(plan.km / speed * 60) : 0) : Math.round(inUnits(plan.km, units) * 100) / 100;
  const presets = plan.activity === "run" ? [3, 5, 8, 12] : plan.activity === "walk" ? [2, 3, 5, 8] : plan.activity === "hike" ? [4, 8, 12, 16] : [10, 20, 30, 40];
  const quickShapes: Plan["shape"][] = ["loop", "return", "point"];
  const customShape = !quickShapes.includes(plan.shape);
  if (customShape) quickShapes.push(plan.shape);
  return <div className="route-controls">
    <div className="distance-control">
      <div><label htmlFor="route-distance">{byTime ? "Estimated duration" : "Distance"}</label><div className="distance-input"><input id="route-distance" type="number" inputMode="decimal" step="any" min={byTime ? 1 : 0.12} value={value || ""} onChange={event => {
        const amount = Number(event.target.value);
        update({ km: byTime ? amount * speed / 60 : inKm(amount, units) });
      }}/><span>{byTime ? "min" : units}</span></div></div>
      <button type="button" className="time-estimate" onClick={() => setByTime(current => !current)} aria-label={byTime ? "Plan by distance" : "Plan by duration"} title={byTime ? "Switch to distance" : "Switch to duration"}><Timer size={15}/> {plan.km > 0 ? byTime ? `~${formatDistance(plan.km * 1000, units)}` : `~${formatTime(plan.km / speed * 3600)}` : byTime ? "Distance" : "Duration"}</button>
    </div>
    <div className="chips distance-presets" aria-label={byTime ? "Duration presets" : "Distance presets"}>{(byTime ? [30, 45, 60, 90] : presets).map(amount => { const km = byTime ? amount * speed / 60 : inKm(amount, units); return <button type="button" key={amount} aria-pressed={Math.abs(km - plan.km) < .01} onClick={() => update({ km })}>{amount} {byTime ? "min" : units}</button>; })}</div>
    <fieldset className="shape-picker"><legend>Route shape</legend>
      <div className="shape-choices">{quickShapes.map(shape => <button type="button" key={shape} aria-pressed={shape === plan.shape} onClick={() => update({ shape })}><ShapeTrace shape={shape}/><span>{shapes[shape]}</span></button>)}</div>
    </fieldset>
    {plan.shape === "point" && <div className="field-stack"><PlaceSearch label="Finish location" current={plan.end} onSelect={end => update({ end })}/><button type="button" className="start-action" aria-pressed={fields.pick === "end"} onClick={() => fields.onPick("end")}><Flag size={16}/> Pick finish on map</button></div>}
  </div>;
}

export function PlanningWorkbench({ fields, stage, setStage, edit, busy, fast, clearStart, generate, applyLanguage, showWorkout, failure, cancel, slow }: {
  fields: FieldsProps; stage: Stage; setStage: (value: Stage) => void; edit: boolean; busy: boolean; fast: boolean;
  clearStart: () => void; generate: () => void; applyLanguage: (plan: DraftPlan) => void; showWorkout: boolean;
  failure: string; cancel: () => void; slow: boolean;
}) {
  const { plan } = fields;
  const titles = ["Where are you starting?", "How are you getting out?", "Give it a shape.", "Make it yours."];
  const form = useRef<HTMLDivElement>(null);
  const previous = useRef(stage);
  useEffect(() => {
    if (previous.current !== stage) form.current?.focus({ preventScroll: true });
    previous.current = stage;
  }, [stage]);
  const summary = [plan.start?.label, activities[plan.activity].short, plan.km > 0 ? formatDistance(plan.km * 1000, fields.units) : null];
  return <section className="workbench">
    <div className="workbench-header"><h1>{edit ? "Edit route" : "Plan a route"}</h1>{plan.start && <span className="workbench-start"><MapPin size={14}/>{plan.start.label}</span>}</div>
    <nav className="planner-steps" aria-label="Planning steps">{stages.map((label, index) => <button type="button" key={label} disabled={busy} aria-current={index === stage ? "step" : undefined} onClick={() => setStage(index as Stage)}><span>{label}</span></button>)}</nav>
    <div className="planner-content" key={stage} ref={form} tabIndex={-1} aria-labelledby="stage-title">
      <h2 id="stage-title">{titles[stage]}</h2>
      {stage === 0 && <StartPicker fields={fields} open clear={clearStart} choose={place => { fields.onStart(place); if (!plan.start) setStage(fast ? 2 : 1); }}/>}
      {stage === 1 && <div className="outing-choices"><ActivityChoices selected={plan.activity} onChange={activity => fields.onActivity?.(activity)}/>
        <div className="chips outing-types" aria-label="Activity type">{activities[plan.activity].types.map(subtype => <button key={subtype} type="button" aria-pressed={plan.subtype === subtype} onClick={() => fields.update({ subtype })}>{subtype}</button>)}</div></div>}
      {stage === 2 && <RouteControls fields={fields}/>}
      {stage === 3 && <div className="planner-options">
        {(plan.strictGain || plan.priorities?.elevation === "required") ? <p className="muted">Required elevation range is set in Advanced controls.</p> : <div className="quick-terrain" aria-label="Elevation preference">{(["As flat as possible", "Rolling terrain", "Hilly terrain"] as const).map((hill, index) => <button type="button" key={hill} aria-pressed={plan.hill === hill} onClick={() => fields.update({ hill, strictGain: false, priorities: { ...plan.priorities, elevation: plan.priorities?.elevation === "required" ? "preferred" : plan.priorities?.elevation } })}>{["Flatter", "Rolling", "Hilly"][index]}</button>)}</div>}
        <details className="stage-disclosure"><summary>Surface and surroundings <ChevronDown size={16}/></summary><PlanFields step={4} {...fields}/></details>
        <details className="stage-disclosure" open={showWorkout || undefined}><summary><Timer size={16}/> Workout <ChevronDown size={16}/></summary><WorkoutBuilder {...fields}/></details>
        <details className="stage-disclosure"><summary><SlidersHorizontal size={16}/> Advanced controls <ChevronDown size={16}/></summary><div className="field-stack">
          {([2, 3, 5, 6] as const).map((step, index) => <details key={step} className="settings-details"><summary>{["Distance and duration", "Waypoints, direction and avoid areas", "Elevation and grade", "Scoring priorities"][index]}<ChevronDown size={15}/></summary><PlanFields step={step} {...fields}/></details>)}
          <PriorityEditor {...fields}/>
        </div></details>
        <LanguagePlanner plan={plan} apply={applyLanguage}/>
        {plan.start && <Conditions key={plan.start.coordinates.join(",")} start={plan.start}/>}
      </div>}
    </div>
    {failure && <p className="planner-error" role="alert">{failure}</p>}
    <div className="planner-footer">
      <div className="planner-summary">{summary.filter(Boolean).join(" · ")}</div>
      {busy ? <div className="plan-progress" role="status"><span className="spinner"/><span>{slow ? "Checking more paths…" : "Finding routes…"}</span><button type="button" className="text-button" onClick={cancel}>Cancel</button></div> :
        <div className="planner-buttons">
          {stage > 0 && <button type="button" className="button secondary" onClick={() => setStage((stage - 1) as Stage)}><ArrowLeft size={17}/> Back</button>}
          {stage < 2 ? <button type="button" className="button primary" onClick={() => setStage((stage + 1) as Stage)} disabled={stage === 0 && !plan.start}>Continue <ArrowRight size={17}/></button> :
            <><button type="button" className="button primary" onClick={generate}><RouteIcon size={17}/> {edit ? "Update route" : "Find routes"}</button>{stage === 2 && <button type="button" className="text-button planner-more" onClick={() => setStage(3)}>More options</button>}</>}
        </div>}
    </div>
  </section>;
}
