"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ArrowLeft, ArrowRight, ArrowUpRight, Bookmark, ChevronDown, Compass, Download, FolderOpen,
  Home, LocateFixed, MapPin, Plus, Route as RouteIcon, SlidersHorizontal, Trash2, UserRound, Watch, X,
} from "lucide-react";
import { activities, changeActivity, defaultPlan, draftPlanSchema, formatDistance, planSchema, templates, type Activity, type DraftPlan, type Place, type Plan, type Point, type Position, type Route } from "@/lib/model";
import { downloadRoute, GPX_MAX_BYTES, importGpx, routeFile } from "@/lib/gpx";
import { defaults, learnedDefaults, loadData, rememberPlace, STORAGE_KEY, type LocalData } from "@/lib/storage";
import { BrandMark, templateIcons } from "./icons";
import PlaceSearch from "./place-search";
import { PlanFields, type PickKind } from "./wizard";
import { RouteChoice, RouteDetail, RouteListItem } from "./route-detail";
import { PlanningWorkbench, StartPicker, type Stage } from "./planning-workbench";
import { Refinements, RouteComparison, RouteMemory } from "./stage-results";
import { ExploreFeatures } from "./stage-context";
import { DevicePanel } from "./device-panel";
import { InstallPanel } from "./offline-app";
import { refine, refinementCandidates, routePins, type Refinement } from "@/lib/refinements";
import { routeColors } from "@/lib/map-visuals";
import type { ExploreFeature } from "@/lib/explore";

const RouteMap = dynamic(() => import("./map"), { ssr: false, loading: () => <div className="map-frame map-placeholder"><span className="spinner"/> Loading map…</div> });
const noRoutes: Route[] = [];
const noPlaces: Place[] = [];
const noAreas: Plan["avoid"] = [];
const nav = [
  { id: "home", label: "Home", icon: Home },
  { id: "create", label: "Plan", icon: Plus },
  { id: "explore", label: "Explore", icon: Compass },
  { id: "library", label: "Library", icon: Bookmark },
  { id: "profile", label: "Settings", icon: UserRound },
] as const;
type RouteSnapshot = { routes: Route[]; active: Route; plan: Plan };
type Destination = typeof nav[number]["id"] | "results" | "detail";
const pickLabels: Record<PickKind, string> = { start: "Choose a start", end: "Choose a finish", waypoint: "Add a waypoint", avoid: "Mark an area to avoid" };

function hashDestination(): Destination {
  const hash = window.location.hash.slice(1);
  return nav.some(item => item.id === hash) ? hash as Destination : "home";
}

function EmptyState({ title, description, icon: Icon }: { title: string; description: string; icon: typeof Bookmark }) {
  return <div className="empty-state"><span><Icon size={20}/></span><div><strong>{title}</strong><p>{description}</p></div></div>;
}

function Modal({ children, titleId, close }: { children: ReactNode; titleId: string; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);
  return <dialog ref={dialog} className="dialog" aria-labelledby={titleId} onCancel={event => { event.preventDefault(); close(); }}>{children}</dialog>;
}

export default function Wayform() {
  const [data, setData] = useState<LocalData>(defaults);
  const [hydrated, setHydrated] = useState(false);
  const [storageError, setStorageError] = useState(false);
  const [view, setView] = useState<Destination>("home");
  const [plan, setPlan] = useState<DraftPlan>(defaultPlan);
  const [center, setCenter] = useState<Place | null>(null);
  const [step, setStep] = useState<Stage>(0);
  const [fast, setFast] = useState(false);
  const [withWorkout, setWithWorkout] = useState(false);
  const [undoStack, setUndoStack] = useState<RouteSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<RouteSnapshot[]>([]);
  const [mapCenterPoint, setMapCenterPoint] = useState<Position | null>(null);
  const [featureList, setFeatureList] = useState<ExploreFeature[]>([]);
  const [tileFeatures, setTileFeatures] = useState<ExploreFeature[]>([]);
  const [feature, setFeature] = useState<ExploreFeature | null>(null);
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [collection, setCollection] = useState("");
  const [presetName, setPresetName] = useState("");
  const [focus, setFocus] = useState(0);
  const [edit, setEdit] = useState(false);
  const [pick, setPick] = useState<PickKind | null>(null);
  const [results, setResults] = useState<Route[]>([]);
  const [active, setActive] = useState<Route | null>(null);
  const [highlight, setHighlight] = useState<Point | null>(null);
  const [busy, setBusy] = useState(false);
  const [slow, setSlow] = useState(false);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [failure, setFailure] = useState("");
  const [toast, setToast] = useState("");
  const [allTemplates, setAllTemplates] = useState(false);
  const [rename, setRename] = useState(false);
  const [newName, setNewName] = useState("");
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [resetConfirm, setResetConfirm] = useState(false);
  const [libraryTab, setLibraryTab] = useState<"saved" | "recent">("saved");
  const [filter, setFilter] = useState("all");
  const [sort, setSort] = useState("date");
  const [profileSection, setProfileSection] = useState<"preferences" | "devices">("preferences");
  const [preferred, setPreferred] = useState<DraftPlan>(defaultPlan);
  const [detailFrom, setDetailFrom] = useState<Destination>("library");
  const request = useRef<AbortController | null>(null);
  const hasResults = useRef(false);
  hasResults.current = results.length > 0;
  const locationRequest = useRef(0);
  const mapAnchor = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const importInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const stored = loadData();
    setData(stored); setPlan({ ...stored.preferred, start: stored.planningStart }); setPreferred(stored.preferred); setCenter(stored.planningStart); setMapCenterPoint(stored.planningStart?.coordinates ?? null);
    setView(hashDestination());
    setHydrated(true);
    const change = () => {
      request.current?.abort();
      request.current = null;
      locationRequest.current++;
      setBusy(false); setSlow(false); setFailure(""); setPick(null);
      setView(window.location.hash === "#results" && hasResults.current ? "results" : hashDestination());
    };
    window.addEventListener("popstate", change);
    fetch("/api/config", { cache: "no-store" }).then(response => response.json()).then(value => setConfigured(value.routingConfigured === true)).catch(() => {});
    return () => { window.removeEventListener("popstate", change); request.current?.abort(); locationRequest.current++; };
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      setStorageError(false);
    } catch {
      setStorageError(true);
    }
  }, [data, hydrated]);

  useEffect(() => {
    const medium = window.matchMedia("(prefers-color-scheme: dark)");
    const sync = () => document.documentElement.dataset.theme = data.appearance === "system" ? (medium.matches ? "dark" : "light") : data.appearance;
    sync();
    medium.addEventListener("change", sync);
    return () => medium.removeEventListener("change", sync);
  }, [data.appearance]);

  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(() => setToast(""), 4200);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  useEffect(() => {
    panel.current?.scrollTo({ top: 0 });
    if (window.matchMedia("(max-width: 850px)").matches) window.scrollTo({ top: 0, behavior: "instant" });
  }, [view]);

  const patch = (value: Partial<LocalData>) => setData(current => ({ ...current, ...value }));
  const update = (value: Partial<DraftPlan>) => {
    setPlan(current => ({ ...current, ...value }));
    setFailure("");
  };
  const go = (destination: Destination) => {
    setView(destination); setPick(null); setHighlight(null); setFailure(""); setRename(false); setDeleteId(null); setResetConfirm(false);
    const fragment = destination === "results" || destination === "detail" ? (destination === "results" ? "results" : detailFrom === "home" ? "home" : "library") : destination;
    if (window.location.hash !== `#${fragment}`) window.history.pushState(null, "", `#${fragment}`);
  };
  const cancel = () => {
    request.current?.abort();
    request.current = null;
    setBusy(false); setSlow(false);
  };
  function navigate(destination: typeof nav[number]["id"]) {
    cancel();
    locationRequest.current++;
    if (destination === "create" && view !== "create") {
      setPlan({ ...(data.activityPlans[data.preferred.activity] ?? data.preferred), start: center }); setStep(center ? 1 : 0); setEdit(false); setFast(false); setWithWorkout(false);
    }
    go(destination);
  }
  function startCreate(activity?: Activity, template?: typeof templates[number]) {
    const initial = { ...(data.activityPlans[activity ?? data.preferred.activity] ?? data.preferred), start: center };
    let next = activity && activity !== initial.activity ? changeActivity(initial, activity) : initial;
    if (template) {
      const { activity: kind, subtype, km, hill, environment, shape, surface, quality } = template;
      next = { ...changeActivity(initial, kind), subtype, km, end: null, waypoints: [], avoid: [], heading: null,
        shape: shape ?? "loop", hill: hill ?? "Mostly flat", surface: surface ?? [], environment: environment ?? [], quality: quality ?? [],
        strictDistance: false, strictGain: false, strictGrade: false, minGain: undefined, maxGain: undefined, maxGrade: undefined, priorities: undefined, workout: undefined };
    }
    setPlan(next); setEdit(false); setStep(center && (activity || template) ? 2 : center ? 1 : 0); setFast(false); setWithWorkout(false); go("create");
  }

  const usePlace = (place: Place) => {
    locationRequest.current++;
    setPick(null); setCenter(place); setMapCenterPoint(place.coordinates); setFeature(null); setFeatureList([]); setFocus(value => value + 1);
    update({ start: place });
    setData(current => ({ ...current, planningStart: place, recentPlaces: rememberPlace(current.recentPlaces, place) }));
  };
  const saveStart = (place: Place) => {
    setData(current => ({ ...current, starts: rememberPlace(current.starts, place) }));
    setToast("Starting location saved on this device.");
  };
  const locate = () => {
    if (!navigator.geolocation) {
      setToast("Location is unavailable here. Search or pick a point on the map.");
      return;
    }
    const id = ++locationRequest.current;
    navigator.geolocation.getCurrentPosition(position => {
      if (id !== locationRequest.current) return;
      const { latitude, longitude, accuracy } = position.coords;
      usePlace({ label: "Current location", coordinates: [longitude, latitude] });
      if (view === "create" && step === 0) setStep(fast ? 2 : 1);
      setToast(accuracy > 300 ? "Location is approximate. Confirm your start on the map." : "Current location selected.");
    }, () => {
      if (id === locationRequest.current) setToast("Location unavailable. Search or pick a point on the map.");
    }, { timeout: 10000, maximumAge: 45000 });
  };
  const choosePick = (kind: PickKind) => {
    setPick(pick === kind ? null : kind);
    if (pick !== kind && window.matchMedia("(max-width: 850px)").matches) {
      mapAnchor.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  };
  const pickPlace = (point: Position) => {
    if (!pick) return;
    const place: Place = { label: `${point[1].toFixed(5)}, ${point[0].toFixed(5)}`, coordinates: point };
    if ((view === "results" || view === "detail") && active && (pick === "waypoint" || pick === "avoid")) {
      const old = active.plan;
      const next = pick === "waypoint" ? { ...old, waypoints: [...old.waypoints, place] } :
        { ...old, avoid: [...old.avoid, { place, radius: 150 }] };
      setPick(null);
      void generate(next, snapshot(active));
      return;
    }
    if (pick === "start") { usePlace(place); if (view === "create" && step === 0) setStep(fast ? 2 : 1); }
    if (pick === "end") update({ end: place });
    if (pick === "waypoint" && plan.waypoints.length < 4) update({ waypoints: [...plan.waypoints, place] });
    if (pick === "avoid" && plan.avoid.length < 3) update({ avoid: [...plan.avoid, { place, radius: 300 }] });
    setPick(null);
  };

  const snapshot = (route: Route): RouteSnapshot => ({ routes: results.some(item => item.id === route.id) ? results : [route], active: route, plan: route.plan });
  const restore = (entry: RouteSnapshot) => {
    setPlan(entry.plan); setActive(entry.active); setCenter(entry.plan.start); setResults(entry.routes); go("results");
  };
  function undoRedo(direction: "undo" | "redo") {
    if (!active || busy) return;
    const stack = direction === "undo" ? undoStack : redoStack;
    const entry = stack.at(-1);
    if (!entry) return;
    const original = snapshot(active);
    if (direction === "undo") {
      setUndoStack(stack.slice(0, -1)); setRedoStack(current => [...current, original].slice(-12));
    } else {
      setRedoStack(stack.slice(0, -1)); setUndoStack(current => [...current, original].slice(-12));
    }
    restore(entry);
  }
  const applyRefinement = (route: Route, action: Refinement) => {
    const next = refine(route, action);
    if (action === "half") next.waypoints = routePins(route);
    void generate(next, snapshot(route), action);
  };
  async function generate(nextPlan = plan, original?: RouteSnapshot, action?: Refinement) {
    if (request.current) return;
    if (!nextPlan.start) { setStep(0); setFailure("Choose a starting point."); return; }
    const parsed = planSchema.safeParse(nextPlan);
    if (!parsed.success) {
      if (parsed.error.issues.some(issue => issue.path[0] === "end" || issue.path[0] === "km")) setStep(2);
      setFailure(parsed.error.issues[0].message);
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setFailure(""); setBusy(true); setSlow(false); setPick(null);
    const timer = window.setTimeout(() => setSlow(true), 4200);
    try {
      const response = await fetch("/api/routes", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data), signal: controller.signal,
      });
      const body = await response.json() as { routes?: Route[]; error?: string; suggestions?: string[] };
      if (!response.ok) throw new Error(body.error || "Unable to generate routes.");
      const incoming = body.routes ?? [];
      const routes = original && action ? refinementCandidates(original.active, incoming, action) : incoming;
      if (!routes.length) {
        setFailure(incoming.length && action === "half" ? "The alternatives did not keep enough of the first half while changing the second. The original route is still available." :
          incoming.length && action === "distinct" ? "The alternatives shared too much of your original route. Try a new starting direction or a different start." :
            `No route met these settings. ${body.suggestions?.join(" ") ?? "Try a different start, a wider distance range, or another route shape."}`);
        return;
      }
      if (controller.signal.aborted) return;
      if (original) setUndoStack(current => [...current, original].slice(-12));
      else setUndoStack([]);
      setRedoStack([]);
      setPlan(parsed.data); setResults(routes); setActive(routes[0]); setCenter(parsed.data.start);
      setData(current => ({ ...current, planningStart: parsed.data.start, recent: [...routes, ...current.recent.filter(route => !routes.some(value => value.id === route.id))].slice(0, 12), recentPlaces: rememberPlace(current.recentPlaces, parsed.data.start), activityPlans: { ...current.activityPlans, [parsed.data.activity]: parsed.data } }));
      go("results");
    } catch (error) {
      if (!controller.signal.aborted) setFailure(error instanceof Error ? error.message : "Unable to generate routes.");
    } finally {
      window.clearTimeout(timer);
      if (request.current === controller) {
        request.current = null; setBusy(false); setSlow(false);
      }
    }
  }
  const showRoute = (route: Route, origin: Destination = view) => {
    setActive(route); setDetailFrom(origin); go("detail");
  };
  const saveRoute = (route: Route) => {
    setData(current => ({ ...current, saved: current.saved.some(value => value.id === route.id) ? current.saved : [route, ...current.saved] }));
    setToast("Route saved to this device.");
  };
  const editRoute = (route: Route, reverse = false) => {
    const copy = reverse && route.plan.end ? {
      ...route.plan, start: route.plan.end, end: route.plan.start, waypoints: [...route.plan.waypoints].reverse(), heading: null,
    } : route.plan;
    setPlan(copy); setCenter(copy.start); setStep(2); setEdit(true); setFast(false);
    go("create");
  };
  const replaceRoute = (route: Route) => {
    setActive(route);
    setResults(current => current.map(value => value.id === route.id ? route : value));
    setData(current => ({
      ...current, saved: current.saved.map(item => item.id === route.id ? route : item),
      recent: current.recent.map(item => item.id === route.id ? route : item),
    }));
  };
  const confirmRename = (event: React.FormEvent) => {
    event.preventDefault();
    if (!active || !newName.trim()) return;
    replaceRoute({ ...active, name: newName.trim().slice(0, 120) }); setRename(false); setToast("Route renamed.");
  };
  const duplicate = (route: Route) => {
    const copy = { ...route, id: crypto.randomUUID(), name: `${route.name.slice(0, 112)} copy`, created: new Date().toISOString() };
    saveRoute(copy); showRoute(copy, "library"); setToast("Duplicate saved to your library.");
  };
  const share = async (route: Route) => {
    const file = routeFile(route);
    try {
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: route.name });
      else {
        downloadRoute(route);
        setToast("GPX downloaded. Attach the file to share it.");
      }
    } catch (error) {
      if (!(error instanceof Error && error.name === "AbortError")) setToast("Sharing failed. Use Export GPX to download the file.");
    }
  };
  const importTrack = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      if (file.size > GPX_MAX_BYTES) throw new Error("Choose a GPX file smaller than 2.5 MB.");
      const route = importGpx(await file.text(), file.name);
      saveRoute(route); showRoute(route, "library"); setToast("GPX track imported to this device.");
    } catch (error) {
      setToast(error instanceof Error ? error.message : "The GPX file could not be imported.");
    }
  };
  const reset = () => {
    setData(defaults); setPreferred(defaultPlan); setPlan(defaultPlan); setCenter(null); setMapCenterPoint(null);
    setActive(null); setResults([]); setResetConfirm(false); setUndoStack([]); setRedoStack([]); setFeatureList([]); setFeature(null);
    try { localStorage.removeItem(STORAGE_KEY); } catch {}
    setToast("Local Wayform information cleared.");
  };

  const visibleRoutes = useMemo(() => (libraryTab === "saved" ? data.saved : data.recent)
    .filter(route => filter === "all" || (filter === "gpx" ? route.source === "gpx" : route.source !== "gpx" && route.plan.activity === filter))
    .filter(route => (!onlyFavorites || route.memory?.favorite) && (!collection || route.memory?.collection?.trim() === collection))
    .sort((a, b) => sort === "distance" ? a.meters - b.meters : sort === "elevation" ? (b.ascent ?? -Infinity) - (a.ascent ?? -Infinity) : b.created.localeCompare(a.created)),
  [libraryTab, data.saved, data.recent, filter, sort, onlyFavorites, collection]);
  const displayedRoutes = useMemo(() => view === "results" ? results : (view === "detail" || (view === "create" && edit)) && active ? [active] : noRoutes, [view, results, active, edit]);
  const mapCenter = view === "detail" && active ? active.plan.start : view === "create" ? plan.start : center;
  const mapPlan = view === "create" ? plan : view === "results" || view === "detail" ? active?.plan : null;
  const activeNav = view === "results" ? "create" : view === "detail" ? (detailFrom === "results" ? "create" : detailFrom) : view;
  const learned = useMemo(() => learnedDefaults(data, data.preferred.activity), [data]);
  const clearStart = () => {
    locationRequest.current++;
    setCenter(null); setMapCenterPoint(null); setFeatureList([]); setTileFeatures([]);
    patch({ planningStart: null }); update({ start: null }); setPick(null);
  };
  const applyLanguage = (value: DraftPlan) => {
    setPlan(value); setWithWorkout(!!value.workout); setFailure("");
  };
  const memorize = (route: Route, memory: NonNullable<Route["memory"]>) => {
    const updated = { ...route, memory };
    replaceRoute(updated);
    setData(current => current.saved.some(item => item.id === updated.id) ? current : { ...current, saved: [updated, ...current.saved] });
  };
  const collections = [...new Set(data.saved.map(route => route.memory?.collection?.trim()).filter((name): name is string => !!name))].sort();
  const showMap = view !== "profile" && view !== "library";
  const fromDetail = () => {
    go(detailFrom);
    if (detailFrom === "results") setActive(results.find(route => route.id === active?.id) ?? results[0] ?? null);
  };
  const useActivity = (activity: Activity) => {
    if (activity === plan.activity) return;
    const remembered = data.activityPlans[activity];
    if (remembered && !edit) {
      const inferred = data.learn && fast && !remembered.strictGain && remembered.priorities?.elevation !== "required" ? learnedDefaults(data, activity) : {};
      setPlan({ ...remembered, ...inferred, start: plan.start }); setFailure("");
      return;
    }
    update(changeActivity(plan, activity));
  };
  const fields = {
    plan, update, onActivity: useActivity, units: data.units, starts: data.starts, recentPlaces: data.recentPlaces,
    onStart: usePlace, onSaveStart: () => { if (plan.start) saveStart(plan.start); }, onLocate: locate, pick, onPick: choosePick,
  };

  return <div className="app-shell">
    <header className="topbar" inert={!hydrated}>
      <button type="button" className="brand" onClick={() => navigate("home")} aria-label="Wayform home"><span className="brand-icon"><BrandMark size={23}/></span><span>wayform<span className="brand-period">.</span></span></button>
      <nav className="desktop-nav" aria-label="Primary navigation">{nav.map(({ id, label, icon: Icon }) => <button type="button" key={id} aria-current={activeNav === id ? "page" : undefined} onClick={() => navigate(id)}><Icon size={16}/>{label}</button>)}</nav>
      <button type="button" className="header-place" onClick={() => navigate("explore")}><MapPin size={15}/><span>{center?.label ?? "Choose a start"}</span><ChevronDown size={13}/></button>
    </header>
    <main inert={!hydrated} className={`workspace view-${view} ${showMap ? "has-map map-workspace" : "wide-view"}`}>
      <div className="panel" ref={panel}>
        {storageError && <p className="inline-error" role="alert">Device storage is full or unavailable. Export important routes before closing this page.</p>}
        {view === "home" && <>
          <section className="home-intro">
            <h1>Where to?</h1>
            <StartPicker fields={{ ...fields, plan: { ...plan, start: center }, onSaveStart: () => { if (center) saveStart(center); } }} choose={usePlace} clear={clearStart}/>
            <div className="home-actions">
              <button type="button" className="button primary" onClick={() => startCreate()}><RouteIcon size={18}/> Plan a route <ArrowRight size={18} className="action-arrow"/></button>
              {center && <button type="button" className="text-button" onClick={() => {
                const next = { ...data.preferred, ...(data.learn && !data.preferred.strictGain && data.preferred.priorities?.elevation !== "required" ? learned : {}), start: center };
                setPlan(next); setStep(2); setEdit(false); setFast(true); go("create");
              }}>Quick plan <ArrowUpRight size={15}/></button>}
            </div>
          </section>
          <section className="home-section templates-section"><div className="section-heading"><h2>Start with an outing</h2><button type="button" className="text-button" aria-expanded={allTemplates} onClick={() => setAllTemplates(!allTemplates)}>{allTemplates ? "Show fewer" : "View all"} <ArrowUpRight size={15}/></button></div>
            <div className="templates">{(allTemplates ? templates : templates.slice(0, 3)).map((template, index) => {
              const Icon = templateIcons[index];
              return <button type="button" key={template.name} className="template" onClick={() => startCreate(undefined, template)}><span className={`template-icon tone-${index % 3}`}><Icon size={18}/></span><strong>{template.name}</strong><span className="template-distance">{formatDistance(template.km * 1000, data.units)}</span><ArrowRight size={16}/></button>;
            })}</div>
          </section>
          {(data.recent.length > 0 || data.saved.length > 0) && <section className="home-section"><div className="section-heading"><h2>Pick up where you left off</h2><button type="button" className="text-button" onClick={() => { setLibraryTab(data.recent.length ? "recent" : "saved"); navigate("library"); }}>Library <ArrowUpRight size={15}/></button></div>
            {(data.recent.length ? data.recent : data.saved).slice(0, 4).map(route => <RouteListItem key={route.id} route={route} units={data.units} onClick={() => showRoute(route)}/>)}</section>}
        </>}

        {view === "create" && <PlanningWorkbench fields={fields} stage={step} setStage={value => { setStep(value); setPick(null); setFailure(""); }}
          edit={edit} busy={busy} fast={fast} clearStart={clearStart} applyLanguage={applyLanguage} showWorkout={withWorkout}
          generate={() => void generate(plan, edit && active ? snapshot(active) : undefined)} failure={failure || (configured === false ? "Routing is temporarily unavailable." : "")}
          cancel={cancel} slow={slow}/>}

        {view === "explore" && <section className="stacked-page">
          <h1>Explore</h1>
          <PlaceSearch label="Explore locations" current={center} onSelect={usePlace}/>
          <div className="button-row wrap"><button type="button" className="button secondary" onClick={locate}><LocateFixed size={16}/> Use my location</button><button type="button" className="button secondary" aria-pressed={pick === "start"} onClick={() => choosePick("start")}><MapPin size={16}/> Pick on map</button><button type="button" className="button secondary" disabled={!center} onClick={() => center && saveStart(center)}><Bookmark size={16}/> Save start</button></div>
          <button type="button" className="button primary" disabled={!center} onClick={() => startCreate()}>Plan from here <ArrowRight size={17}/></button>
          <ExploreFeatures area={mapCenterPoint} fallback={tileFeatures} features={featureList} current={feature} select={setFeature}
            loadFeatures={value => { setFeatureList(value); setFeature(null); }} planVia={place => {
              const next: DraftPlan = { ...data.preferred, start: center, shape: "loop", waypoints: [place], end: null };
              setPlan(next); setFast(false); setWithWorkout(false); setStep(center ? 2 : 0); setEdit(false); go("create"); if (center) void generate(next);
            }}/>
          {data.starts.length > 0 && <div><h2>Saved starting locations</h2><div className="chips">{data.starts.map(place => <button key={place.coordinates.join(",")} type="button" onClick={() => usePlace(place)}>{place.label}</button>)}</div></div>}
        </section>}

        {view === "results" && active && <section className="stacked-page results-page">
          <button type="button" className="text-button back-link" onClick={() => { setStep(2); go("create"); }}><ArrowLeft size={16}/> Back to plan</button>
          <div className="results-heading"><h1>{results.length > 1 ? "Choose a route" : "Your route"}</h1><span>{results.length} {results.length === 1 ? "option" : "options"}</span></div>
          {results.length > 1 && <div className="route-choices" aria-label="Route alternatives">{results.map((route, index) => <RouteChoice route={route} index={index} units={data.units} selected={route.id === active.id}
            key={route.id} onClick={() => { setActive(route); setHighlight(null); }}/>)}</div>}
          {results.length > 1 && <details className="stage-disclosure"><summary>Compare side by side <ChevronDown size={17}/></summary><RouteComparison routes={results} active={active.id} units={data.units} select={route => { setActive(route); setHighlight(null); }}/></details>}
          <Refinements route={active} busy={busy} change={action => applyRefinement(active, action)} waypoint={choosePick} undo={() => undoRedo("undo")} redo={() => undoRedo("redo")} canUndo={undoStack.length > 0} canRedo={redoStack.length > 0}/>
          {busy && <div className="generation-status" role="status"><span className="spinner"/> Finding alternatives… <button type="button" className="text-button" onClick={cancel}>Cancel</button></div>}
          {failure && <p className="inline-error" role="alert">{failure}</p>}
          <RouteDetail route={active} color={routeColors[Math.max(0, displayedRoutes.findIndex(route => route.id === active.id)) % routeColors.length]} units={data.units} saved={data.saved.some(route => route.id === active.id)} onHover={setHighlight} actions={{
            save: () => saveRoute(active), rename: () => { setRename(true); setNewName(active.name); }, duplicate: () => duplicate(active), edit: () => editRoute(active),
            reverse: () => editRoute(active, true), exportFile: () => downloadRoute(active), share: () => void share(active),
          }}/>
          <RouteMemory route={active} save={value => memorize(active, value)}/>

        </section>}

        {view === "detail" && active && <section className="stacked-page">
          <button type="button" className="text-button back-link" onClick={fromDetail}><ArrowLeft size={16}/> {detailFrom === "results" ? "Back to alternatives" : detailFrom === "home" ? "Back home" : "Back to library"}</button>
          <Refinements route={active} busy={busy} change={action => applyRefinement(active, action)} waypoint={choosePick} undo={() => undoRedo("undo")} redo={() => undoRedo("redo")} canUndo={undoStack.length > 0} canRedo={redoStack.length > 0}/>
          {busy && <div className="generation-status" role="status"><span className="spinner"/> Finding alternatives… <button type="button" className="text-button" onClick={cancel}>Cancel</button></div>}
          {failure && <p className="inline-error" role="alert">{failure}</p>}
          <RouteDetail route={active} color={routeColors[Math.max(0, displayedRoutes.findIndex(route => route.id === active.id)) % routeColors.length]} units={data.units} saved={data.saved.some(route => route.id === active.id)} onHover={setHighlight} actions={{
            save: () => saveRoute(active), rename: () => { setRename(true); setNewName(active.name); }, duplicate: () => duplicate(active), edit: () => editRoute(active),
            reverse: () => editRoute(active, true), exportFile: () => downloadRoute(active), share: () => void share(active),
          }}/>
          <RouteMemory route={active} save={value => memorize(active, value)}/>
        </section>}

        {view === "library" && <section className="stacked-page library-page">
          <div className="wide-heading"><h1>Route library</h1><button type="button" className="button primary" onClick={() => importInput.current?.click()}><Download size={17}/> Import GPX</button></div>
          <input className="sr-only" type="file" ref={importInput} accept=".gpx,application/gpx+xml" aria-label="Import GPX file" onChange={importTrack}/>
          <div className="library-controls"><div className="tab-switch"><button type="button" aria-pressed={libraryTab === "saved"} onClick={() => setLibraryTab("saved")}>Saved <span>{data.saved.length}</span></button><button type="button" aria-pressed={libraryTab === "recent"} onClick={() => setLibraryTab("recent")}>Recent <span>{data.recent.length}</span></button></div>
            <label className="select-inline"><span className="sr-only">Filter activity</span><select value={filter} onChange={event => setFilter(event.target.value)}><option value="all">All activities</option>{Object.entries(activities).map(([key, activity]) => <option value={key} key={key}>{activity.label}</option>)}<option value="gpx">Imported GPX</option></select></label>
            <label className="select-inline"><span className="sr-only">Sort routes</span><select value={sort} onChange={event => setSort(event.target.value)}><option value="date">Newest first</option><option value="distance">Shortest first</option><option value="elevation">Most elevation gain</option></select></label></div>
          <div className="library-controls"><button type="button" className="button secondary" aria-pressed={onlyFavorites} onClick={() => setOnlyFavorites(!onlyFavorites)}>Favorites only</button>
            {collections.length > 0 && <label className="select-inline"><span className="sr-only">Filter collection</span><select value={collection} onChange={event => setCollection(event.target.value)}><option value="">All collections</option>{collections.map(name => <option key={name}>{name}</option>)}</select></label>}</div>
          {visibleRoutes.length ? <div>{visibleRoutes.map(route => <div key={route.id} className="library-row"><RouteListItem route={route} units={data.units} onClick={() => showRoute(route, "library")}/>
            <button type="button" className="icon-button delete-button" aria-label={`Delete ${route.name}`} onClick={() => setDeleteId(route.id)}><Trash2 size={16}/></button></div>)}</div> :
            <EmptyState icon={FolderOpen} title={filter === "all" && !onlyFavorites && !collection ? (libraryTab === "saved" ? "No saved routes yet" : "No recent routes yet") : "No routes match this filter"} description={libraryTab === "saved" ? "Save a generated route or import a GPX track." : "Create a route to start your history."}/>}
        </section>}

        {view === "profile" && <section className="stacked-page profile-page">
          <h1>Settings</h1>
          <div className="tab-switch"><button type="button" aria-pressed={profileSection === "preferences"} onClick={() => setProfileSection("preferences")}><SlidersHorizontal size={16}/> Preferences</button><button type="button" aria-pressed={profileSection === "devices"} onClick={() => setProfileSection("devices")}><Watch size={17}/> Devices</button></div>
          {profileSection === "devices" ? <DevicePanel/> :
            <><section className="settings-group"><h2>Display</h2><div className="settings-selects"><label className="field"><span>Units</span><select value={data.units} onChange={event => patch({ units: event.target.value as LocalData["units"] })}><option value="km">Kilometers</option><option value="mi">Miles</option></select></label>
              <label className="field"><span>Appearance</span><select value={data.appearance} onChange={event => patch({ appearance: event.target.value as LocalData["appearance"] })}><option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option></select></label>
              <label className="field"><span>Map style</span><select value={data.mapStyle} onChange={event => patch({ mapStyle: event.target.value as LocalData["mapStyle"] })}><option value="outdoors">Outdoors</option><option value="minimal">Minimal</option><option value="night">Night</option>{process.env.NEXT_PUBLIC_TOPO_STYLE_URL && <option value="topographic">Topographic</option>}{process.env.NEXT_PUBLIC_SATELLITE_STYLE_URL && <option value="satellite">Satellite</option>}</select></label></div></section>
            <section className="settings-group"><h2>Quick generate defaults</h2><p className="muted">These settings fill in a new plan. Quick generate uses your current planning location.</p>
              {[0, 2, 3, 4, 5, 6].map((index, position) => <details className="settings-details" key={index}><summary>{["Activity", "Distance", "Shape and waypoints", "Terrain", "Elevation", "Priorities"][position]}<ChevronDown size={17}/></summary>
                <PlanFields {...fields} step={index} plan={preferred} update={value => setPreferred(current => ({ ...current, ...value }))} onActivity={activity => setPreferred(current => changeActivity(current, activity))} onPick={() => setToast("Use place search here, or pick points on the map in Create.")}/></details>)}
              <PlaceSearch label="Default start" current={preferred.start} onSelect={start => setPreferred(value => ({ ...value, start }))}/>
              <button type="button" className="button primary" onClick={() => {
                const checked = draftPlanSchema.safeParse(preferred);
                if (!checked.success) { setToast(checked.error.issues[0].message); return; }
                patch({ preferred: checked.data, ...(preferred.start ? { planningStart: preferred.start } : {}) }); if (preferred.start) setCenter(preferred.start); setToast("Defaults saved on this device.");
              }}>Save defaults</button></section>
            <section className="settings-group"><h2>Activity presets</h2>
              <label className="field"><span>Preset name</span><input maxLength={60} value={presetName} onChange={event => setPresetName(event.target.value)} placeholder="Weekend trail run"/></label>
              <button type="button" className="button secondary" disabled={!presetName.trim() || data.presets.length >= 12} onClick={() => {
                const checked = draftPlanSchema.safeParse(preferred);
                if (!checked.success) { setToast(checked.error.issues[0].message); return; }
                patch({ presets: [{ id: crypto.randomUUID(), name: presetName.trim(), plan: checked.data }, ...data.presets] }); setPresetName("");
              }}>Save these defaults as a preset</button>
              {data.presets.map(preset => <div className="list-field" key={preset.id}><button type="button" className="text-button" onClick={() => {
                setPreferred(preset.plan); patch({ preferred: preset.plan, ...(preset.plan.start ? { planningStart: preset.plan.start } : {}) }); if (preset.plan.start) setCenter(preset.plan.start); setToast("Preset applied to Quick Generate.");
              }}>{preset.name}</button><button type="button" className="icon-button" aria-label={`Remove preset ${preset.name}`} onClick={() => patch({presets: data.presets.filter(item => item.id !== preset.id)})}><Trash2 size={16}/></button></div>)}
            </section>
            <section className="settings-group"><h2>Learned preferences</h2>
              <label className="check-field"><input type="checkbox" checked={data.learn} onChange={event => patch({learn: event.target.checked})}/>Use highly rated completed routes for Quick Generate</label>
              <p className="muted">{[learned.shape, learned.hill, ...(learned.surface ?? [])].filter(Boolean).join(" · ") || "No consistent preferences yet. Rate at least two completed routes for the same activity."}</p>
              <button type="button" className="button secondary" onClick={() => { patch({learnSince: new Date().toISOString()}); setToast("Learned preferences reset. Route ratings are kept."); }}>Reset learned preferences</button>
            </section>
            <section className="settings-group"><h2>Saved starting locations</h2>{data.starts.length ? data.starts.map(place => <div key={place.coordinates.join(",")} className="list-field"><span><MapPin size={16}/>{place.label}</span><button type="button" className="icon-button" aria-label={`Remove ${place.label}`} onClick={() => patch({ starts: data.starts.filter(value => value !== place) })}><Trash2 size={16}/></button></div>) : <p className="muted">Save a starting location from Create or Explore.</p>}</section>
            <InstallPanel/>
            <section className="settings-group"><h2>Local data and privacy</h2><p className="muted">Wayform stores your preferences, places, and routes in this browser. Place searches go to Photon. Generating routes sends selected coordinates and constraints to openrouteservice. The map provider receives tile requests for the map area you view.</p><button type="button" className="button secondary danger" onClick={() => setResetConfirm(true)}><Trash2 size={16}/> Clear local Wayform data</button></section></>}
        </section>}
      </div>

      {showMap && <section className="map-panel" aria-label="Planning map" ref={mapAnchor}>

        <RouteMap center={mapCenter} routes={displayedRoutes} active={active?.id ?? null} waypoints={mapPlan?.waypoints ?? noPlaces} avoid={mapPlan?.avoid ?? noAreas}
          finish={mapPlan?.shape === "point" ? mapPlan.end : null} highlight={highlight} style={data.mapStyle} units={data.units}
          onStyle={mapStyle => patch({ mapStyle })} onRoute={id => { const route = results.find(value => value.id === id); if (view === "results" && route) { setActive(route); setHighlight(null); } }}
          onLocate={view === "results" || view === "detail" ? () => { navigate("explore"); locate(); } : locate}
          features={view === "explore" ? featureList : undefined} selectedFeature={feature?.id} onFeature={id => setFeature(featureList.find(item => item.id === id) ?? null)}
          onMapCenter={view === "explore" ? (point, features) => { setMapCenterPoint(point); setTileFeatures(features); } : undefined}
          onPick={pick ? pickPlace : null} pickLabel={pick ? pickLabels[pick] : ""} onCancelPick={() => setPick(null)} focus={focus}/>
        <div className="map-caption">{mapCenter ? <><MapPin size={14}/><span>{mapCenter.label}</span></> : <><Compass size={14}/><span>World map</span></>}</div>
      </section>}
    </main>

    <nav inert={!hydrated} className="bottom-nav" aria-label="Mobile navigation">{nav.map(({ id, label, icon: Icon }) => <button type="button" key={id} aria-current={activeNav === id ? "page" : undefined} onClick={() => navigate(id)}><span><Icon size={20}/></span>{label}</button>)}</nav>
    {toast && <div className="toast" role="status">{toast}<button type="button" className="plain-icon" aria-label="Dismiss message" onClick={() => setToast("")}><X size={16}/></button></div>}
    {rename && <Modal titleId="rename-title" close={() => setRename(false)}><form onSubmit={confirmRename}><h2 id="rename-title">Rename route</h2><label className="field"><span>Route name</span><input autoFocus value={newName} maxLength={120} onChange={event => setNewName(event.target.value)} required/></label><div className="button-row"><button type="button" className="button secondary" onClick={() => setRename(false)}>Cancel</button><button type="submit" className="button primary">Save name</button></div></form></Modal>}
    {deleteId && <Modal titleId="delete-title" close={() => setDeleteId(null)}><h2 id="delete-title">Remove this route?</h2><p className="muted">This removes the route from {libraryTab === "saved" ? "your saved routes" : "your recent routes"} on this device.</p><div className="button-row"><button type="button" className="button secondary" onClick={() => setDeleteId(null)}>Cancel</button><button type="button" className="button primary" onClick={() => { setData(current => ({ ...current, [libraryTab]: current[libraryTab].filter(route => route.id !== deleteId) })); setDeleteId(null); }}>Remove route</button></div></Modal>}
    {resetConfirm && <Modal titleId="reset-title" close={() => setResetConfirm(false)}><h2 id="reset-title">Clear Wayform data?</h2><p className="muted">This removes saved routes, history, locations, and preferences on this device.</p><div className="button-row"><button type="button" className="button secondary" onClick={() => setResetConfirm(false)}>Cancel</button><button type="button" className="button primary" onClick={reset}>Clear all</button></div></Modal>}
  </div>;
}
