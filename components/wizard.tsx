"use client";

import { Bookmark, Check, ChevronDown, CircleHelp, Crosshair, Flag, MapPin, Plus, SlidersHorizontal, X } from "lucide-react";
import { useState } from "react";
import { activities, changeActivity, environments, formatDistance, hills, inKm, inUnits, qualities, shapes, surfaces, type Activity, type DraftPlan, type Place, type Plan, type Units } from "@/lib/model";
import { activityIcons, HillTrace, ShapeTrace } from "./icons";
import PlaceSearch from "./place-search";

export type PickKind = "start" | "end" | "waypoint" | "avoid";
export type FieldsProps = {
  plan: DraftPlan; update: (patch: Partial<DraftPlan>) => void; units: Units; onActivity?: (activity: Activity) => void;
  starts: Place[]; recentPlaces: Place[]; onStart: (place: Place) => void;
  onSaveStart: () => void; onLocate: () => void;
  pick: PickKind | null; onPick: (kind: PickKind) => void;
};

export function ActivityChoices({ selected, onChange, compact = false }: { selected: Activity; onChange: (activity: Activity) => void; compact?: boolean }) {
  return <div className={`activity-grid ${compact ? "activity-compact" : ""}`}>{Object.entries(activities).map(([key, info]) => {
    const activity = key as Activity;
    const Icon = activityIcons[activity];
    return <button type="button" key={key} aria-pressed={selected === key} className={selected === key ? "selected" : ""} onClick={() => onChange(activity)}><Icon size={20}/><span>{compact ? info.short : info.label}</span></button>;
  })}</div>;
}

function ChipGroup<T extends string>({ options, values, onChange }: { options: readonly T[]; values: T[]; onChange: (values: T[]) => void }) {
  return <div className="chips">{options.map(option => <button type="button" key={option} aria-pressed={values.includes(option)} onClick={() => onChange(values.includes(option) ? values.filter(value => value !== option) : [...values, option])}>{values.includes(option) && <Check size={14}/>} {option}</button>)}</div>;
}

function Num({ label, value, onChange, min, max, step = "any" }: { label: string; value: number | undefined; onChange: (value: number | undefined) => void; min: number; max: number; step?: number | "any" }) {
  return <label className="field"><span>{label}</span><input type="number" min={min} max={max} step={step} value={value ?? ""} onChange={event => onChange(event.target.value === "" ? undefined : event.target.valueAsNumber)}/></label>;
}

function CheckField({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) {
  return <label className="check-field"><input type="checkbox" checked={checked} onChange={event => onChange(event.target.checked)}/><span>{label}</span></label>;
}

function Advanced({ title, children }: { title: string; children: React.ReactNode }) {
  return <details className="advanced"><summary><SlidersHorizontal size={17}/>{title}<ChevronDown size={16}/></summary><div>{children}</div></details>;
}

export function PlanFields({ step, ...props }: FieldsProps & { step: number }) {
  const { plan, update, units, starts, recentPlaces, onStart, onSaveStart, onLocate, onPick, pick } = props;
  const [duration, setDuration] = useState(false);
  const pace = activities[plan.activity].kmh;
  const unitKm = (value: number) => Math.round(inUnits(value, units) * 100) / 100;
  const height = (meters: number | undefined) => meters === undefined ? undefined : units === "mi" ? Math.round(meters * 3.28084) : meters;
  const meters = (value: number | undefined) => value === undefined || units === "km" ? value : value / 3.28084;
  const chooseStart = (place: Place) => onStart(place);
  const max = plan.shape === "point" ? 200 : 100;
  switch (step) {
    case 0:
      return <div className="field-stack"><ActivityChoices selected={plan.activity} onChange={props.onActivity ?? (activity => update(changeActivity(plan, activity)))}/>
        <label className="field"><span>Activity type</span><select value={plan.subtype} onChange={event => update({ subtype: event.target.value })}>{activities[plan.activity].types.map(type => <option key={type}>{type}</option>)}</select></label>
      </div>;
    case 1:
      return <div className="field-stack">
        <PlaceSearch label="Starting location" current={plan.start} onSelect={chooseStart}/>
        <div className="button-row wrap"><button type="button" className="button secondary" onClick={onLocate}><Crosshair size={16}/> Use my location</button><button type="button" className="button secondary" aria-pressed={pick === "start"} onClick={() => onPick("start")}><MapPin size={16}/> Pick on map</button><button type="button" className="button secondary" disabled={!plan.start} onClick={onSaveStart}><Bookmark size={16}/> Save start</button></div>
        {[{ label: "Saved starts", values: starts }, { label: "Recent starts", values: recentPlaces }].filter(group => group.values.length).map(group => <div key={group.label}><h3 className="field-title">{group.label}</h3><div className="chips">{group.values.map(place => <button type="button" key={place.coordinates.join(",")} onClick={() => chooseStart(place)}>{place.label}</button>)}</div></div>)}
      </div>;
    case 2:
      return <div className="field-stack">
        <div className="tab-switch"><button type="button" aria-pressed={!duration} onClick={() => setDuration(false)}>Distance</button><button type="button" aria-pressed={duration} onClick={() => setDuration(true)}>Duration</button></div>
        <Num label={duration ? "Estimated time (minutes)" : `Target distance (${units})`} value={duration ? Math.round(plan.km / pace * 60) : unitKm(plan.km)}
          min={duration ? 1 : unitKm(0.2)} max={duration ? Math.floor(max / pace * 60) : unitKm(max)}
          onChange={value => update({ km: value === undefined ? 0 : duration ? value / 60 * pace : Number(inKm(value, units).toFixed(4)) })}/>
        <input className="distance-slider" type="range" aria-label="Adjust target distance" min={0.2} max={Math.max(Math.min(max, activities[plan.activity].distance * 3), Math.min(max, plan.km))} step={0.1}
          value={Math.min(max, Math.max(0.2, plan.km))} onChange={event => update({ km: event.target.valueAsNumber })}/>
        <div className="chips" aria-label="Distance presets">{[0.5, 1, 1.5, 2].map(factor => {
          const km = Math.round(activities[plan.activity].distance * factor);
          return <button type="button" key={factor} aria-pressed={plan.km === km} onClick={() => update({ km })}>{formatDistance(km * 1000, units)}</button>;
        })}</div>
        <p className="muted">Planning estimate of {Math.round(plan.km / pace * 60)} min at {unitKm(pace)} {units}/h. Terrain and stops affect your actual time.</p>
        <Advanced title="Distance range and tolerance">
          <div className="two-fields">
            <Num label={`Minimum (${units})`} value={plan.minKm === undefined ? undefined : unitKm(plan.minKm)} min={unitKm(0.2)} max={unitKm(200)} onChange={value => update({ minKm: value === undefined ? undefined : inKm(value, units) })}/>
            <Num label={`Maximum (${units})`} value={plan.maxKm === undefined ? undefined : unitKm(plan.maxKm)} min={unitKm(0.2)} max={unitKm(200)} onChange={value => update({ maxKm: value === undefined ? undefined : inKm(value, units) })}/>
          </div>
          <Num label="Distance tolerance (%)" value={plan.tolerance} min={5} max={50} onChange={value => update({ tolerance: value ?? 0 })}/>
          <CheckField label="Require the requested distance range" checked={plan.strictDistance} onChange={strictDistance => update({ strictDistance })}/>
          <p className="muted">Explicit minimum and maximum values override that side of the tolerance range.</p>
        </Advanced>
      </div>;
    case 3:
      return <div className="field-stack">
        <div className="choice-grid">{Object.entries(shapes).map(([key, label]) => {
          const shape = key as Plan["shape"];
          return <button type="button" key={key} aria-pressed={plan.shape === key} onClick={() => update({ shape })}><ShapeTrace shape={shape}/><span>{label}</span></button>;
        })}</div>
        {plan.shape === "eight" && <p className="muted">Two separate loops joined at the start. Availability depends on the local path network and extra waypoints are unsupported.</p>}
        {plan.shape === "point" && <div className="field-stack"><h3 className="field-title">Finish location</h3><PlaceSearch label="Finish location" current={plan.end} onSelect={end => update({ end })}/><button type="button" className="button secondary" aria-pressed={pick === "end"} onClick={() => onPick("end")}><Flag size={16}/> Pick finish on map</button></div>}
        <Advanced title="Direction, waypoints and avoid areas">
          <label className="field"><span>Preferred initial direction</span><select value={plan.heading ?? ""} onChange={event => update({ heading: event.target.value ? Number(event.target.value) : null })}><option value="">Any direction</option><option value="0">North</option><option value="45">Northeast</option><option value="90">East</option><option value="135">Southeast</option><option value="180">South</option><option value="225">Southwest</option><option value="270">West</option><option value="315">Northwest</option></select></label>
          <h3 className="field-title">Required waypoints</h3>
          {plan.waypoints.map((place, index) => <div className="list-field" key={index}><span>{index + 1}. {place.label}</span><button type="button" className="plain-icon" aria-label={`Remove waypoint ${index + 1}`} onClick={() => update({ waypoints: plan.waypoints.filter((_, point) => point !== index) })}><X size={16}/></button></div>)}
          {plan.shape !== "eight" && plan.waypoints.length < 4 && <><PlaceSearch label="Waypoint" onSelect={place => update({ waypoints: [...plan.waypoints, place] })}/><button type="button" className="button secondary" aria-pressed={pick === "waypoint"} onClick={() => onPick("waypoint")}><Plus size={16}/> Pick waypoint on map</button></>}
          <h3 className="field-title">Areas to avoid</h3>
          {plan.avoid.map((area, index) => <div className="avoid-editor" key={index}><div className="list-field"><span>{area.place.label}</span><button type="button" className="plain-icon" aria-label={`Remove area ${index + 1}`} onClick={() => update({ avoid: plan.avoid.filter((_, point) => point !== index) })}><X size={16}/></button></div>
            <Num label="Radius (m)" min={100} max={1500} value={area.radius} onChange={value => update({ avoid: plan.avoid.map((item, point) => point === index ? { ...item, radius: value ?? 0 } : item) })}/></div>)}
          {plan.avoid.length < 3 && <><PlaceSearch label="Area to avoid" onSelect={place => update({ avoid: [...plan.avoid, { place, radius: 300 }] })}/><button type="button" className="button secondary" aria-pressed={pick === "avoid"} onClick={() => onPick("avoid")}><Plus size={16}/> Pick avoid area on map</button></>}
        </Advanced>
      </div>;
    case 4:
      return <div className="field-stack"><div><h3 className="field-title">Preferred surfaces</h3><ChipGroup options={surfaces} values={plan.surface} onChange={surface => update({ surface })}/></div><div><h3 className="field-title">Preferred surroundings</h3><ChipGroup options={environments} values={plan.environment} onChange={environment => update({ environment })}/></div><p className="notice"><CircleHelp size={17}/> Environmental tags and sidewalk data are often incomplete. Wayform identifies which preferences it could verify.</p></div>;
    case 5:
      return <div className="field-stack"><div className="choice-grid hill-choices">{hills.map((hill, index) =>
        <button type="button" key={hill} aria-pressed={plan.hill === hill} onClick={() => update({ hill, ...(hill !== "Custom gain range" ? { strictGain: false } : {}) })}><HillTrace index={index}/><span>{hill}</span></button>
      )}</div>
      {plan.hill === "Custom gain range" && <><div className="two-fields"><Num label={`Minimum gain (${units === "mi" ? "ft" : "m"})`} min={0} max={height(15000)!} value={height(plan.minGain)} onChange={value => update({ minGain: meters(value) })}/><Num label={`Maximum gain (${units === "mi" ? "ft" : "m"})`} min={0} max={height(15000)!} value={height(plan.maxGain)} onChange={value => update({ maxGain: meters(value) })}/></div><CheckField label="Require the custom elevation range" checked={plan.strictGain} onChange={strictGain => update({ strictGain })}/></>}
      <Advanced title="Maximum gradient"><Num label="Maximum grade (%)" min={1} max={60} value={plan.maxGrade} onChange={maxGrade => update({ maxGrade, ...(maxGrade === undefined ? { strictGrade: false } : {}) })}/><CheckField label="Require the maximum gradient" checked={plan.strictGrade} onChange={strictGrade => update({ strictGrade })}/><p className="muted">Grade is estimated over 40–100 m where the elevation samples allow.</p></Advanced></div>;
    case 6:
      return <div className="field-stack"><ChipGroup options={qualities} values={plan.quality} onChange={quality => update({ quality })}/><p className="notice"><CircleHelp size={17}/> Access and activity rules from the routing network are constraints. These quality preferences are flexible.</p></div>;
    default:
      return null;
  }
}
