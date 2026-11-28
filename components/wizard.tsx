"use client";

import { ArrowLeft, ArrowRight, Bookmark, Check, ChevronDown, CircleHelp, Compass, Crosshair, Flag, MapPin, Plus, Route as RouteIcon, SlidersHorizontal, X } from "lucide-react";
import { useState } from "react";
import { activities, changeActivity, environments, formatDistance, hills, inKm, inUnits, planSchema, qualities, shapes, surfaces, type Activity, type Place, type Plan, type Units } from "@/lib/model";
import { activityIcons, HillTrace, ShapeTrace } from "./icons";
import PlaceSearch from "./place-search";

export const steps = [
  { name: "Activity", title: "How are you getting out?", sub: "Choose an activity and the kind of outing you have in mind." },
  { name: "Start", title: "Where are you starting?", sub: "Search for a place, choose from your locations, or pick a point on the map." },
  { name: "Distance", title: "How far do you want to go?", sub: "Set a target distance or plan around the time you have." },
  { name: "Shape", title: "What shape fits your outing?", sub: "Tell us how you want the route to start, end, and move between them." },
  { name: "Terrain", title: "What do you want underfoot?", sub: "Choose surfaces and surroundings you’d enjoy. Coverage varies by location." },
  { name: "Elevation", title: "How much climbing feels right?", sub: "Pick an elevation preference or set your own range." },
  { name: "Priorities", title: "What else matters to you?", sub: "Preferences help rank routes when the geographic data supports them." },
  { name: "Review", title: "Ready to find your route?", sub: "Review the plan before Wayform checks the real path network." },
] as const;

export type PickKind = "start" | "end" | "waypoint" | "avoid";
export type FieldsProps = {
  plan: Plan; update: (patch: Partial<Plan>) => void; units: Units; onActivity?: (activity: Activity) => void;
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
        <div className="button-row wrap"><button type="button" className="button secondary" onClick={onLocate}><Crosshair size={16}/> Use my location</button><button type="button" className="button secondary" aria-pressed={pick === "start"} onClick={() => onPick("start")}><MapPin size={16}/> Pick on map</button><button type="button" className="button secondary" onClick={onSaveStart}><Bookmark size={16}/> Save start</button></div>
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

export function Wizard({ step, setStep, generate, busy, edit, ...props }: FieldsProps & {
  step: number; setStep: (step: number) => void; generate: () => void; busy: boolean; edit: boolean;
}) {
  const { plan, units } = props;
  const [error, setError] = useState("");
  const terrainQuestion = {
    run: "Choose the surfaces you want for this run. For a specific workout section, open the workout builder.",
    walk: "Pick walking surfaces, parks, or waterfronts. Confirm accessibility with a trusted local source.",
    hike: "Choose terrain and viewpoints. Trail difficulty is shown only where it is tagged.",
    road: "Choose road surfaces. For a minimum share of mapped cycling paths, use Advanced Builder.",
    gravel: "Choose gravel, pavement, or a mix. Untagged surfaces are listed as unknown.",
    mtb: "Choose your preferred trail surfaces. Check technical ratings and current access before riding.",
  };
  const sections = [
    activities[plan.activity].label + " · " + plan.subtype,
    plan.start.label,
    `${formatDistance(plan.km * 1000, units)} · ±${plan.tolerance}% tolerance${plan.priorities?.distance === "required" || (plan.priorities?.distance === undefined && plan.strictDistance) ? " · required" : ""}`,
    [shapes[plan.shape], plan.shape === "point" && plan.end?.label, plan.waypoints.length > 0 && `${plan.waypoints.length} waypoint(s)`, plan.avoid.length > 0 && `${plan.avoid.length} avoid area(s)`].filter(Boolean).join(" · "),
    [...plan.surface, ...plan.environment].join(", ") || "Any surface or surroundings",
    [plan.hill, plan.maxGrade !== undefined && `up to ${plan.maxGrade}% grade`, (plan.strictGain || plan.strictGrade) && "required limit"].filter(Boolean).join(" · "),
    [...plan.quality, ...(plan.workout ? [`${plan.workout.parts.length} workout components`] : []), ...Object.entries(plan.priorities ?? {}).filter(([, value]) => value === "required" || (typeof value === "object" && value.level === "required")).map(([key]) => `Required ${key}`)].join(", ") || "No extra preferences",
  ];
  const next = () => {
    const checked = planSchema.safeParse(plan);
    if (!checked.success) {
      const paths = [["activity", "subtype"], ["start"], ["km", "minKm", "maxKm", "tolerance"], ["shape", "end", "waypoints", "avoid"], ["surface", "environment"], ["hill", "minGain", "maxGain", "strictGain", "strictGrade", "maxGrade"], ["quality"]];
      const problem = checked.error.issues.find(issue => step === 7 || paths[step]?.includes(String(issue.path[0])));
      if (problem) {
        setError(problem.message);
        return;
      }
    }
    setError("");
    if (step === 7) generate();
    else setStep(step + 1);
  };
  return <div className="wizard">
    <div className="wizard-top"><div className="eyebrow">{edit ? "Route editor" : "Route planner"}</div><span>{step + 1} / {steps.length}</span></div>
    <div className="progress-steps" aria-label="Planning steps">{steps.map((item, index) => <button type="button" key={item.name} className={index <= step ? "reached" : ""} aria-current={index === step ? "step" : undefined} aria-label={item.name} title={item.name} onClick={() => { setError(""); setStep(index); }}/>)}</div>
    <h1>{steps[step].title}</h1><p className="muted intro">{step === 4 ? terrainQuestion[plan.activity] : steps[step].sub}</p>
    {step === 7 ? <div className="review-list">{sections.map((value, index) => <button type="button" key={index} onClick={() => { setError(""); setStep(index); }}><span><strong>{steps[index].name}</strong><small>{value}</small></span><span className="text-link">Edit</span></button>)}</div> : <PlanFields key={step} step={step} {...props}/>}
    {error && <p className="inline-error" role="alert">{error}</p>}
    <div className="wizard-actions">
      <button type="button" className="button secondary" disabled={step === 0 || busy} onClick={() => { setError(""); setStep(step - 1); }}><ArrowLeft size={17}/> Back</button>
      {step >= 4 && step < 7 && <button type="button" className="text-button" onClick={next}>Skip</button>}
      <button type="button" className="button primary" disabled={busy} onClick={next}>{step === 7 ? <><RouteIcon size={18}/> {edit ? "Regenerate routes" : "Generate routes"}</> : <>Continue <ArrowRight size={17}/></>}</button>
    </div>
    {step === 7 && <p className="privacy-line"><Compass size={15}/> Generation sends your planning locations to openrouteservice.</p>}
  </div>;
}
