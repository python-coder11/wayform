"use client";
import { useState } from "react";
import { ArrowRight, Check, ChevronDown, Plus, Sparkles, X } from "lucide-react";
import { corridorGroups, formatDistance, importanceLevels, inKm, inUnits, surfaceGroups, workoutKinds, type DraftPlan, type Plan, type Workout } from "@/lib/model";
import { interpretRoute } from "@/lib/route-language";
import { workoutMeters } from "@/lib/route-intelligence";
import type { FieldsProps } from "./wizard";

export function LanguagePlanner({ plan, apply }: { plan: DraftPlan; apply: (plan: DraftPlan, workout: boolean) => void }) {
  const [prompt, setPrompt] = useState("");
  const [preview, setPreview] = useState<ReturnType<typeof interpretRoute> | null>(null);
  return <details className="stage-disclosure"><summary><Sparkles size={17}/> Describe your route <ChevronDown size={16}/></summary><div className="field-stack">
    <form className="field-stack" onSubmit={event => { event.preventDefault(); setPreview(interpretRoute(prompt, plan)); }}>
      <label className="field"><span>Route request</span><textarea maxLength={400} value={prompt} onChange={event => { setPrompt(event.target.value); setPreview(null); }} placeholder="A five-mile loop with mostly paved paths and minimal elevation" rows={2}/></label>
      <button type="submit" className="button secondary" disabled={prompt.trim().length < 4}>Interpret request</button>
    </form>
    {preview && <div className="request-preview" aria-live="polite"><strong>Interpreted preferences</strong>
      {preview.changes.length ? <ul>{preview.changes.map(change => <li key={change}><Check size={14}/>{change}</li>)}</ul> : <p className="muted">No supported preferences found. Try naming an activity, distance, route shape or surface.</p>}
      {preview.notes.map(note => <p key={note} className="muted">{note}</p>)}
      {preview.changes.length > 0 && <button type="button" className="button primary" onClick={() => { apply(preview.plan, !!preview.plan.workout); setPreview(null); }}>Use these preferences <ArrowRight size={16}/></button>}
    </div>}
  </div></details>;
}

const displayLevel = { none: "No preference", preferred: "Preferred", required: "Required" };
function Level({ label, value, change, estimate = false }: { label: string; value: typeof importanceLevels[number]; change: (value: typeof importanceLevels[number]) => void; estimate?: boolean }) {
  return <label className="field"><span>{label}</span><select value={value} onChange={event => change(event.target.value as typeof value)}>{importanceLevels.filter(level => !estimate || level !== "required").map(level => <option key={level} value={level}>{displayLevel[level]}</option>)}</select></label>;
}

export function PriorityEditor({ plan, update }: Pick<FieldsProps, "plan" | "update">) {
  const priorities = plan.priorities ?? {};
  const save = (patch: Plan["priorities"]) => update({ priorities: { ...priorities, ...patch },
    ...(patch?.distance !== undefined ? { strictDistance: patch.distance === "required" } : {}),
    ...(patch?.elevation !== undefined ? { strictGain: false } : {}),
    ...(patch?.gradient !== undefined ? { strictGrade: false } : {}),
  });
  const surface = priorities.surface ?? { level: "none", group: plan.activity === "gravel" || plan.activity === "mtb" ? "unpaved" : "paved", percent: 70 };
  const corridor = priorities.corridor ?? { level: "none", group: plan.activity === "road" ? "cycling paths" : plan.activity === "walk" ? "pedestrian paths" : "trails", percent: 50 };
  const repeat = priorities.repeat ?? { level: "none", percent: 25 };
  return <div className="field-stack">
    <div className="two-fields">
      <Level label="Distance range" value={priorities.distance ?? (plan.strictDistance ? "required" : "preferred")} change={distance => save({ distance })}/>
      <Level label="Elevation gain" value={priorities.elevation ?? (plan.strictGain ? "required" : "preferred")} change={elevation => save({ elevation })}/>
      <Level label="Maximum gradient" value={priorities.gradient ?? (plan.strictGrade ? "required" : plan.maxGrade ? "preferred" : "none")} change={gradient => save({ gradient })}/>
      <Level label="Navigation simplicity" estimate value={priorities.navigation ?? "none"} change={navigation => save({ navigation })}/>
    </div>
    <div className="two-fields">
      <Level label="Surface distribution" value={surface.level} change={level => save({ surface: { ...surface, level } })}/>
      <Level label="Mapped way type" value={corridor.level} change={level => save({ corridor: { ...corridor, level } })}/>
    </div>
    {surface.level !== "none" && <div className="two-fields"><label className="field"><span>Surface material</span><select value={surface.group} onChange={event => save({ surface: { ...surface, group: event.target.value as typeof surface.group } })}>{surfaceGroups.map(value => <option key={value}>{value}</option>)}</select></label><label className="field"><span>Minimum surface %</span><input type="number" min={1} max={100} value={surface.percent} onChange={event => save({ surface: { ...surface, percent: Number(event.target.value) } })}/></label></div>}
    {corridor.level !== "none" && <div className="two-fields"><label className="field"><span>Way type</span><select value={corridor.group} onChange={event => save({ corridor: { ...corridor, group: event.target.value as typeof corridor.group } })}>{corridorGroups.map(value => <option key={value} value={value}>{value === "quiet streets" ? "Local streets (traffic unknown)" : value}</option>)}</select></label><label className="field"><span>Minimum way type %</span><input type="number" min={1} max={100} value={corridor.percent} onChange={event => save({ corridor: { ...corridor, percent: Number(event.target.value) } })}/></label></div>}
    <div className="two-fields"><Level label="Route repetition" value={repeat.level} change={level => save({ repeat: { ...repeat, level } })}/>
      {repeat.level !== "none" && <label className="field"><span>Maximum estimated repeat %</span><input type="number" min={0} max={100} value={repeat.percent} onChange={event => save({ repeat: { ...repeat, percent: Number(event.target.value) } })}/></label>}</div>
    {plan.activity === "walk" && <Level label="Accessibility" value={priorities.accessibility ?? "none"} change={accessibility => save({ accessibility })}/>}
    <p className="muted">Required surface and way percentages use the whole route, including sections with missing data. Routing cannot verify crossings or accessibility.</p>
    {(priorities.elevation === "required" || priorities.gradient === "required") && <p className="muted">Set the corresponding elevation limits in the Elevation section.</p>}
  </div>;
}

const workoutDefault: Workout = { parts: [{ kind: "Warm-up", amount: 0, unit: "km" }, { kind: "Workout", amount: 0, unit: "km", goal: "continuity" }, { kind: "Cooldown", amount: 0, unit: "km" }] };
export function WorkoutBuilder({ plan, update, units }: Pick<FieldsProps, "plan" | "update" | "units">) {
  const workout = plan.workout;
  const changePart = (index: number, patch: Partial<Workout["parts"][number]>) => {
    if (workout) update({ workout: { ...workout, parts: workout.parts.map((value, position) => position === index ? { ...value, ...patch } : value) } });
  };
  if (!workout) return <div className="field-stack"><p className="muted">Enter the workout you already plan to do. Wayform looks for terrain that fits each part.</p><button type="button" className="button secondary" onClick={() => update({ workout: workoutDefault })}><Plus size={17}/> Add workout components</button></div>;
  return <div className="field-stack">
    <p className="muted">Edit the components to match your existing workout.</p>
    {workout.parts.map((part, index) => <div className="workout-edit-row" key={index}>
      <label className="field"><span>Component {index + 1}</span><select value={part.kind} onChange={event => changePart(index, { kind: event.target.value as typeof part.kind })}>{workoutKinds.map(kind => <option key={kind}>{kind}</option>)}</select></label>
      <label className="field"><span>{part.unit === "min" ? "Minutes" : `Distance (${units})`}</span><input type="number" min="0.01" step="any" value={(part.unit === "km" ? Math.round(inUnits(part.amount, units) * 1000) / 1000 : part.amount) || ""} onChange={event => changePart(index, { amount: part.unit === "km" ? inKm(Number(event.target.value), units) : Number(event.target.value) })}/></label>
      <label className="field"><span>Unit</span><select value={part.unit} onChange={event => changePart(index, { unit: event.target.value as typeof part.unit })}><option value="km">{units}</option><option value="min">min</option></select></label>
      <button type="button" className="plain-icon" aria-label={`Remove component ${index + 1}`} onClick={() => update({ workout: workout.parts.length === 1 ? undefined : { ...workout, parts: workout.parts.filter((_, position) => position !== index) } })}><X size={17}/></button>
      {part.kind === "Workout" && <label className="field workout-goal"><span>Segment preference</span><select value={part.goal ?? "continuity"} onChange={event => changePart(index, { goal: event.target.value as typeof part.goal })}><option value="continuity">Fewer navigation maneuvers</option><option value="steady surface">Consistent mapped surface</option><option value="climb">Climbing terrain</option></select></label>}
    </div>)}
    {workout.parts.some(part => part.unit === "min") && <label className="field"><span>Your planning speed ({units}/h)</span><input type="number" min={0.5} max={35} step="any" value={workout.kmh ? Math.round(inUnits(workout.kmh, units) * 100) / 100 : ""} onChange={event => update({ workout: { ...workout, kmh: event.target.value ? inKm(Number(event.target.value), units) : undefined } })}/></label>}
    <div className="button-row wrap">
      {workout.parts.length < 12 && <button type="button" className="button secondary" onClick={() => update({ workout: { ...workout, parts: [...workout.parts, { kind: "Recovery", amount: 0, unit: "km" }] } })}><Plus size={16}/> Add component</button>}
      <button type="button" className="text-button" onClick={() => update({ workout: undefined })}>Remove workout</button>
    </div>
    {(!workout.parts.some(part => part.unit === "min") || workout.kmh) && <p className="muted">Components cover {formatDistance(workoutMeters(workout), units)}. The route can contain additional distance outside the workout.</p>}
  </div>;
}
