"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ArrowLeft, ArrowRight, ArrowUpRight, Bookmark, ChevronDown, CircleHelp, Compass, Crosshair, Download, FolderOpen,
  Home, LocateFixed, MapPin, Plus, Route as RouteIcon, Search, SlidersHorizontal, Trash2, UserRound, Watch, X,
} from "lucide-react";
import { activities, boulder, changeActivity, defaultPlan, formatDistance, formatHeight, formatTime, planSchema, templates, type Activity, type Place, type Plan, type Point, type Position, type Route } from "@/lib/model";
import { downloadRoute, GPX_MAX_BYTES, importGpx, routeFile } from "@/lib/gpx";
import { defaults, loadData, rememberPlace, STORAGE_KEY, type LocalData } from "@/lib/storage";
import { activityIcons, BrandMark, templateIcons } from "./icons";
import PlaceSearch from "./place-search";
import { ActivityChoices, PlanFields, Wizard, type PickKind } from "./wizard";
import { RouteDetail, RouteListItem } from "./route-detail";

const RouteMap = dynamic(() => import("./map"), { ssr: false, loading: () => <div className="map-frame map-placeholder"><span className="spinner"/> Loading map…</div> });
const noRoutes: Route[] = [];
const noPlaces: Place[] = [];
const noAreas: Plan["avoid"] = [];
const nav = [
  { id: "home", label: "Home", icon: Home },
  { id: "create", label: "Create", icon: Plus },
  { id: "explore", label: "Explore", icon: Compass },
  { id: "library", label: "Library", icon: Bookmark },
  { id: "profile", label: "Profile", icon: UserRound },
] as const;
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
  const [plan, setPlan] = useState<Plan>(defaultPlan);
  const [center, setCenter] = useState<Place>(boulder);
  const [step, setStep] = useState(0);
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
  const [preferred, setPreferred] = useState<Plan>(defaultPlan);
  const [detailFrom, setDetailFrom] = useState<Destination>("library");
  const request = useRef<AbortController | null>(null);
  const locationRequest = useRef(0);
  const mapAnchor = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const importInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const stored = loadData();
    setData(stored); setPlan(stored.preferred); setPreferred(stored.preferred); setCenter(stored.preferred.start);
    setView(hashDestination());
    setHydrated(true);
    const change = () => {
      request.current?.abort();
      request.current = null;
      locationRequest.current++;
      setBusy(false); setSlow(false); setFailure(""); setPick(null);
      setView(hashDestination());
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
  }, [view, step]);

  const patch = (value: Partial<LocalData>) => setData(current => ({ ...current, ...value }));
  const update = (value: Partial<Plan>) => {
    setPlan(current => ({ ...current, ...value }));
    setFailure("");
  };
  const go = (destination: Destination) => {
    setView(destination); setPick(null); setHighlight(null); setFailure(""); setRename(false); setDeleteId(null); setResetConfirm(false);
    const fragment = destination === "results" || destination === "detail" ? (destination === "results" ? "create" : detailFrom === "home" ? "home" : "library") : destination;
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
      setPlan({ ...plan, start: center }); setStep(0); setEdit(false);
    }
    go(destination);
  }
  function startCreate(activity?: Activity, template?: typeof templates[number]) {
    const initial = { ...data.preferred, start: center };
    let next = activity && activity !== initial.activity ? changeActivity(initial, activity) : initial;
    if (template) {
      const { activity: kind, subtype, km, hill, environment, shape, surface, quality } = template;
      next = { ...changeActivity(initial, kind), subtype, km, end: null, waypoints: [], avoid: [], heading: null,
        shape: shape ?? "loop", hill: hill ?? "Mostly flat", surface: surface ?? [], environment: environment ?? [], quality: quality ?? [],
        strictDistance: false, strictGain: false, strictGrade: false, minGain: undefined, maxGain: undefined, maxGrade: undefined };
    }
    setPlan(next); setEdit(false); setStep(0); go("create");
  }

  const usePlace = (place: Place) => {
    setCenter(place); setFocus(value => value + 1);
    update({ start: place });
    setData(current => ({ ...current, recentPlaces: rememberPlace(current.recentPlaces, place) }));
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
    if (pick === "start") usePlace(place);
    if (pick === "end") update({ end: place });
    if (pick === "waypoint" && plan.waypoints.length < 4) update({ waypoints: [...plan.waypoints, place] });
    if (pick === "avoid" && plan.avoid.length < 3) update({ avoid: [...plan.avoid, { place, radius: 300 }] });
    setPick(null);
  };

  async function generate(nextPlan = plan) {
    if (request.current) return;
    const parsed = planSchema.safeParse(nextPlan);
    if (!parsed.success) {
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
      const body = await response.json() as { routes?: Route[]; error?: string };
      if (!response.ok) throw new Error(body.error || "Unable to generate routes.");
      const routes = body.routes ?? [];
      if (!routes.length) {
        setFailure("No route met the current settings. Try a different start, a wider distance range, or another route shape.");
        return;
      }
      setResults(routes); setActive(routes[0]); setCenter(parsed.data.start);
      setData(current => ({ ...current, recent: [...routes, ...current.recent.filter(route => !routes.some(value => value.id === route.id))].slice(0, 12), recentPlaces: rememberPlace(current.recentPlaces, parsed.data.start) }));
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
    setPlan(copy); setCenter(copy.start); setStep(reverse ? 7 : 2); setEdit(true);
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
    setData(defaults); setPreferred(defaultPlan); setPlan(defaultPlan); setCenter(boulder);
    setActive(null); setResults([]); setResetConfirm(false);
    try { localStorage.removeItem(STORAGE_KEY); } catch {}
    setToast("Local Wayform information cleared.");
  };

  const visibleRoutes = useMemo(() => (libraryTab === "saved" ? data.saved : data.recent)
    .filter(route => filter === "all" || (filter === "gpx" ? route.source === "gpx" : route.source !== "gpx" && route.plan.activity === filter))
    .sort((a, b) => sort === "distance" ? a.meters - b.meters : sort === "elevation" ? (b.ascent ?? -Infinity) - (a.ascent ?? -Infinity) : b.created.localeCompare(a.created)),
  [libraryTab, data.saved, data.recent, filter, sort]);
  const displayedRoutes = useMemo(() => view === "results" ? results : view === "detail" && active ? [active] : noRoutes, [view, results, active]);
  const mapCenter = view === "detail" && active ? active.plan.start : view === "create" ? plan.start : center;
  const mapPlan = view === "create" ? plan : view === "results" || view === "detail" ? active?.plan : null;
  const activeNav = view === "results" ? "create" : view === "detail" ? (detailFrom === "results" ? "create" : detailFrom) : view;
  const showMap = view !== "profile" && view !== "library";
  const fromDetail = () => {
    go(detailFrom);
    if (detailFrom === "results") setActive(results.find(route => route.id === active?.id) ?? results[0] ?? null);
  };
  const fields = {
    plan, update, units: data.units, starts: data.starts, recentPlaces: data.recentPlaces,
    onStart: usePlace, onSaveStart: () => saveStart(plan.start), onLocate: locate, pick, onPick: choosePick,
  };

  return <div className="app-shell">
    <header className="topbar">
      <button type="button" className="brand" onClick={() => navigate("home")} aria-label="Wayform home"><span className="brand-icon"><BrandMark size={23}/></span><span>wayform<span className="brand-period">.</span></span></button>
      <nav className="desktop-nav" aria-label="Primary navigation">{nav.map(({ id, label, icon: Icon }) => <button type="button" key={id} aria-current={activeNav === id ? "page" : undefined} onClick={() => navigate(id)}><Icon size={16}/>{label}</button>)}</nav>
      <button type="button" className="header-place" onClick={() => navigate("explore")}><MapPin size={15}/><span>{center.label}</span><ChevronDown size={13}/></button>
      <button type="button" className="mobile-profile icon-button" aria-label="Open profile" onClick={() => navigate("profile")}><UserRound size={18}/></button>
    </header>
    <main className={`workspace view-${view} ${showMap ? "has-map" : "wide-view"}`}>
      <div className="panel" ref={panel}>
        {storageError && <p className="inline-error" role="alert">Device storage is full or unavailable. Export important routes before closing this page.</p>}
        {view === "home" && <>
          <section className="home-intro">
            <div className="eyebrow"><span className="live-dot"/> THE ROUTE PLANNER FOR OUTSIDE</div>
            <h1>Make it<br/> your route<span>.</span></h1>
            <p>Tell us how you want to move. We’ll find real paths that fit your distance, terrain, and time.</p>
            <div className="home-actions"><button type="button" className="button primary" onClick={() => startCreate()}><RouteIcon size={19}/> Create a route <ArrowRight size={19} className="action-arrow"/></button>
              <button type="button" className="button quick-button" onClick={() => {
                const next = { ...data.preferred, start: center };
                setPlan(next); setStep(7); setEdit(false); go("create"); void generate(next);
              }}>Quick generate <ArrowUpRight size={15}/></button></div>
          </section>
          <section className="home-section activity-section"><div className="section-heading"><h2>Choose your activity</h2></div>
            <ActivityChoices selected={data.preferred.activity} onChange={activity => startCreate(activity)} compact/>
          </section>
          <section className="home-section templates-section"><div className="section-heading"><h2>Quick starts</h2><button type="button" className="text-button" onClick={() => setAllTemplates(!allTemplates)}>{allTemplates ? "Show fewer" : "View all"} <ArrowUpRight size={15}/></button></div>
            <div className="templates">{(allTemplates ? templates : templates.slice(0, 3)).map((template, index) => {
              const Icon = templateIcons[index];
              return <button type="button" key={template.name} className="template" onClick={() => startCreate(undefined, template)}><span className={`template-icon tone-${index % 3}`}><Icon size={18}/></span><span><strong>{template.name}</strong><small>{template.description}</small></span><span className="template-distance">{formatDistance(template.km * 1000, data.units)}</span><ArrowUpRight size={15}/></button>;
            })}</div>
          </section>
          <section className="home-section"><div className="section-heading"><h2>Recent routes</h2><button type="button" className="text-button" onClick={() => { setLibraryTab("recent"); navigate("library"); }}>View library <ArrowUpRight size={15}/></button></div>
            {data.recent.length ? data.recent.slice(0, 3).map(route => <RouteListItem key={route.id} route={route} units={data.units} onClick={() => showRoute(route)}/>) : <EmptyState icon={RouteIcon} title="No recent routes" description="Your generated routes will appear here."/>}
          </section>
          <section className="home-section"><div className="section-heading"><h2>Saved routes</h2><button type="button" className="text-button" onClick={() => { setLibraryTab("saved"); navigate("library"); }}>View library <ArrowUpRight size={15}/></button></div>
            {data.saved.length ? data.saved.slice(0, 3).map(route => <RouteListItem key={route.id} route={route} units={data.units} onClick={() => showRoute(route)}/>) : <EmptyState icon={Bookmark} title="No saved routes" description="Save a route or import a GPX track from your library."/>}
          </section>
        </>}

        {view === "create" && <>
          <Wizard {...fields} step={step} setStep={value => { setStep(value); setPick(null); setFailure(""); }} generate={() => void generate()} busy={busy} edit={edit}/>
          {configured === false && step === 7 && !failure && <p className="notice"><CircleHelp size={17}/> Route generation requires an openrouteservice key. See the setup instructions for the server.</p>}
          {busy && <div className="generation-status" role="status"><span className="spinner"/><div><strong>Checking the local path network</strong><p>{slow ? "The routing provider is still calculating alternatives." : "Requesting and comparing activity-specific routes."}</p></div><button type="button" className="text-button" onClick={cancel}>Cancel</button></div>}
          {failure && <p className="inline-error" role="alert">{failure}</p>}
        </>}

        {view === "explore" && <section className="stacked-page">
          <div className="eyebrow">Explore</div><h1>Find a place to start.</h1>
          <p className="muted intro">Browse streets and trails on the map, or search for a place and use it as your starting point.</p>
          <PlaceSearch label="Explore locations" current={center} onSelect={usePlace}/>
          <div className="button-row wrap"><button type="button" className="button secondary" onClick={locate}><LocateFixed size={16}/> Use my location</button><button type="button" className="button secondary" aria-pressed={pick === "start"} onClick={() => choosePick("start")}><MapPin size={16}/> Pick on map</button><button type="button" className="button secondary" onClick={() => saveStart(center)}><Bookmark size={16}/> Save start</button></div>
          <button type="button" className="button primary" onClick={() => startCreate()}>Plan from here <ArrowRight size={17}/></button>
          {data.starts.length > 0 && <div><h2>Saved starting locations</h2><div className="chips">{data.starts.map(place => <button key={place.coordinates.join(",")} type="button" onClick={() => usePlace(place)}>{place.label}</button>)}</div></div>}
        </section>}

        {view === "results" && active && <section className="stacked-page results-page">
          <button type="button" className="text-button back-link" onClick={() => { setStep(7); go("create"); }}><ArrowLeft size={16}/> Back to plan</button>
          <div><div className="eyebrow">Route results</div><h1>Choose your route.</h1><p className="muted intro">{results.length} {results.length === 1 ? "route" : "distinct routes"} found near {plan.start.label}.</p></div>
          <div className="route-alternatives" aria-label="Route alternatives">{results.map((route, index) => {
            const Icon = activityIcons[route.plan.activity];
            return <button type="button" key={route.id} aria-pressed={active.id === route.id} onClick={() => { setActive(route); setHighlight(null); }}><span className="route-list-icon"><Icon size={18}/></span><span><strong>{route.recommendation || `Alternative ${index + 1}`}</strong><small>{formatDistance(route.meters, data.units)} · {formatTime(route.seconds)} · {formatHeight(route.ascent, data.units)} gain</small></span><span className="match-mini">{route.score}%</span></button>;
          })}</div>
          <RouteDetail route={active} units={data.units} saved={data.saved.some(route => route.id === active.id)} onHover={setHighlight} actions={{
            save: () => saveRoute(active), rename: () => { setRename(true); setNewName(active.name); }, duplicate: () => duplicate(active), edit: () => editRoute(active),
            reverse: () => editRoute(active, true), exportFile: () => downloadRoute(active), share: () => void share(active),
          }}/>
          <button type="button" className="button secondary" onClick={() => showRoute(active, "results")}>Open route details <ArrowUpRight size={17}/></button>
        </section>}

        {view === "detail" && active && <section className="stacked-page">
          <button type="button" className="text-button back-link" onClick={fromDetail}><ArrowLeft size={16}/> {detailFrom === "results" ? "Back to alternatives" : detailFrom === "home" ? "Back home" : "Back to library"}</button>
          <RouteDetail route={active} units={data.units} saved={data.saved.some(route => route.id === active.id)} onHover={setHighlight} actions={{
            save: () => saveRoute(active), rename: () => { setRename(true); setNewName(active.name); }, duplicate: () => duplicate(active), edit: () => editRoute(active),
            reverse: () => editRoute(active, true), exportFile: () => downloadRoute(active), share: () => void share(active),
          }}/>
        </section>}

        {view === "library" && <section className="stacked-page library-page">
          <div className="wide-heading"><div><div className="eyebrow">Library</div><h1>Your routes.</h1><p className="muted intro">Saved routes, recent plans, and imported tracks are stored on this device.</p></div><button type="button" className="button primary" onClick={() => importInput.current?.click()}><Download size={17}/> Import GPX</button></div>
          <input className="sr-only" type="file" ref={importInput} accept=".gpx,application/gpx+xml" aria-label="Import GPX file" onChange={importTrack}/>
          <div className="library-controls"><div className="tab-switch"><button type="button" aria-pressed={libraryTab === "saved"} onClick={() => setLibraryTab("saved")}>Saved <span>{data.saved.length}</span></button><button type="button" aria-pressed={libraryTab === "recent"} onClick={() => setLibraryTab("recent")}>Recent <span>{data.recent.length}</span></button></div>
            <label className="select-inline"><span className="sr-only">Filter activity</span><select value={filter} onChange={event => setFilter(event.target.value)}><option value="all">All activities</option>{Object.entries(activities).map(([key, activity]) => <option value={key} key={key}>{activity.label}</option>)}<option value="gpx">Imported GPX</option></select></label>
            <label className="select-inline"><span className="sr-only">Sort routes</span><select value={sort} onChange={event => setSort(event.target.value)}><option value="date">Newest first</option><option value="distance">Shortest first</option><option value="elevation">Most elevation gain</option></select></label></div>
          {visibleRoutes.length ? <div>{visibleRoutes.map(route => <div key={route.id} className="library-row"><RouteListItem route={route} units={data.units} onClick={() => showRoute(route, "library")}/>
            <button type="button" className="icon-button delete-button" aria-label={`Delete ${route.name}`} onClick={() => setDeleteId(route.id)}><Trash2 size={16}/></button></div>)}</div> :
            <EmptyState icon={FolderOpen} title={filter === "all" ? (libraryTab === "saved" ? "No saved routes yet" : "No recent routes yet") : "No routes match this filter"} description={libraryTab === "saved" ? "Save a generated route or import a GPX track." : "Create a route to start your history."}/>}
        </section>}

        {view === "profile" && <section className="stacked-page profile-page">
          <div><div className="eyebrow">Profile</div><h1>Make Wayform yours.</h1><p className="muted intro">Set your defaults for the way you like to move.</p></div>
          <div className="tab-switch"><button type="button" aria-pressed={profileSection === "preferences"} onClick={() => setProfileSection("preferences")}><SlidersHorizontal size={16}/> Preferences</button><button type="button" aria-pressed={profileSection === "devices"} onClick={() => setProfileSection("devices")}><Watch size={17}/> Devices</button></div>
          {profileSection === "devices" ? <section className="settings-group"><div className="section-heading"><h2>Garmin Connect</h2><Watch size={19}/></div><p className="muted">Transfer a Wayform route using its GPX file and Garmin Connect.</p>
            <ol className="numbered"><li>Open your route in Wayform and choose <strong>Export GPX</strong>.</li><li>In Garmin Connect on the web, open <strong>Training &amp; Planning → Courses</strong>, choose <strong>Import</strong>, and select the GPX file.</li><li>Choose a course type, save the course, and select <strong>Send to Device</strong> for a compatible watch.</li><li>Sync the watch with Garmin Connect, then open Courses in the activity’s navigation menu. Menus vary by watch.</li></ol>
            <a className="text-button" href="https://connect.garmin.com/modern/courses" target="_blank" rel="noreferrer">Open Garmin Connect <ArrowUpRight size={15}/></a></section> :
            <><section className="settings-group"><h2>Display</h2><div className="settings-selects"><label className="field"><span>Units</span><select value={data.units} onChange={event => patch({ units: event.target.value as LocalData["units"] })}><option value="km">Kilometers</option><option value="mi">Miles</option></select></label>
              <label className="field"><span>Appearance</span><select value={data.appearance} onChange={event => patch({ appearance: event.target.value as LocalData["appearance"] })}><option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option></select></label>
              <label className="field"><span>Map style</span><select value={data.mapStyle} onChange={event => patch({ mapStyle: event.target.value as LocalData["mapStyle"] })}><option value="outdoors">Outdoors</option><option value="minimal">Minimal</option><option value="night">Night</option></select></label></div></section>
            <section className="settings-group"><h2>Quick generate defaults</h2><p className="muted">These settings fill in a new plan. Quick generate uses your current planning location.</p>
              {[0, 2, 3, 4, 5, 6].map((index, position) => <details className="settings-details" key={index}><summary>{["Activity", "Distance", "Shape and waypoints", "Terrain", "Elevation", "Priorities"][position]}<ChevronDown size={17}/></summary>
                <PlanFields {...fields} step={index} plan={preferred} update={value => setPreferred(current => ({ ...current, ...value }))} onPick={() => setToast("Use place search here, or pick points on the map in Create.")}/></details>)}
              <PlaceSearch label="Default start" current={preferred.start} onSelect={start => setPreferred(value => ({ ...value, start }))}/>
              <button type="button" className="button primary" onClick={() => {
                const checked = planSchema.safeParse(preferred);
                if (!checked.success) { setToast(checked.error.issues[0].message); return; }
                patch({ preferred: checked.data }); setCenter(preferred.start); setToast("Defaults saved on this device.");
              }}>Save defaults</button></section>
            <section className="settings-group"><h2>Saved starting locations</h2>{data.starts.length ? data.starts.map(place => <div key={place.coordinates.join(",")} className="list-field"><span><MapPin size={16}/>{place.label}</span><button type="button" className="icon-button" aria-label={`Remove ${place.label}`} onClick={() => patch({ starts: data.starts.filter(value => value !== place) })}><Trash2 size={16}/></button></div>) : <p className="muted">Save a starting location from Create or Explore.</p>}</section>
            <section className="settings-group"><h2>Local data and privacy</h2><p className="muted">Wayform stores your preferences, places, and routes in this browser. Place searches go to Photon. Generating routes sends selected coordinates and constraints to openrouteservice. The map provider receives tile requests for the map area you view.</p><button type="button" className="button secondary danger" onClick={() => setResetConfirm(true)}><Trash2 size={16}/> Clear local Wayform data</button></section></>}
        </section>}
      </div>

      {showMap && <section className="map-panel" aria-label="Planning map" ref={mapAnchor}>
        <div className="map-header"><div><span className="eyebrow"><span className="live-dot"/> {view === "home" ? "PLANNING AREA" : view === "results" ? "ROUTE COMPARISON" : view === "detail" ? "ROUTE MAP" : "MAP VIEW"}</span>
          <h2>{mapCenter.label}</h2></div>{view === "home" ? <button type="button" className="button secondary map-search-toggle" aria-label="Change location" onClick={() => navigate("explore")}><Search size={16}/> <span>Change location</span></button> :
          pick ? <button type="button" className="button secondary" onClick={() => setPick(null)}><X size={16}/> Cancel</button> : null}</div>
        <RouteMap center={mapCenter} routes={displayedRoutes} active={active?.id ?? null} waypoints={mapPlan?.waypoints ?? noPlaces} avoid={mapPlan?.avoid ?? noAreas}
          finish={mapPlan?.shape === "point" ? mapPlan.end : null} highlight={highlight} style={data.mapStyle} units={data.units}
          onStyle={mapStyle => patch({ mapStyle })} onRoute={id => { const route = results.find(value => value.id === id); if (view === "results" && route) { setActive(route); setHighlight(null); } }}
          onLocate={view === "results" || view === "detail" ? () => { navigate("explore"); locate(); } : locate}
          onPick={pick ? pickPlace : null} pickLabel={pick ? pickLabels[pick] : ""} focus={focus}/>
        <div className="map-footer"><span><Crosshair size={14}/> {mapCenter.coordinates[1].toFixed(3)}°, {mapCenter.coordinates[0].toFixed(3)}°</span><button type="button" className="text-button" onClick={() => view === "home" ? navigate("explore") : setFocus(value => value + 1)}>{view === "home" ? "Explore map" : "Recenter map"} <ArrowUpRight size={14}/></button></div>
      </section>}
    </main>

    <nav className="bottom-nav" aria-label="Mobile navigation">{nav.map(({ id, label, icon: Icon }) => <button type="button" key={id} aria-current={activeNav === id ? "page" : undefined} onClick={() => navigate(id)}><span><Icon size={20}/></span>{label}</button>)}</nav>
    {toast && <div className="toast" role="status">{toast}<button type="button" className="plain-icon" aria-label="Dismiss message" onClick={() => setToast("")}><X size={16}/></button></div>}
    {rename && <Modal titleId="rename-title" close={() => setRename(false)}><form onSubmit={confirmRename}><h2 id="rename-title">Rename route</h2><label className="field"><span>Route name</span><input autoFocus value={newName} maxLength={120} onChange={event => setNewName(event.target.value)} required/></label><div className="button-row"><button type="button" className="button secondary" onClick={() => setRename(false)}>Cancel</button><button type="submit" className="button primary">Save name</button></div></form></Modal>}
    {deleteId && <Modal titleId="delete-title" close={() => setDeleteId(null)}><h2 id="delete-title">Remove this route?</h2><p className="muted">This removes the route from {libraryTab === "saved" ? "your saved routes" : "your recent routes"} on this device.</p><div className="button-row"><button type="button" className="button secondary" onClick={() => setDeleteId(null)}>Cancel</button><button type="button" className="button primary" onClick={() => { setData(current => ({ ...current, [libraryTab]: current[libraryTab].filter(route => route.id !== deleteId) })); setDeleteId(null); }}>Remove route</button></div></Modal>}
    {resetConfirm && <Modal titleId="reset-title" close={() => setResetConfirm(false)}><h2 id="reset-title">Clear Wayform data?</h2><p className="muted">This removes saved routes, history, locations, and preferences on this device.</p><div className="button-row"><button type="button" className="button secondary" onClick={() => setResetConfirm(false)}>Cancel</button><button type="button" className="button primary" onClick={reset}>Clear all</button></div></Modal>}
  </div>;
}
