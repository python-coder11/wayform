import { Bike, Footprints, Mountain, MoveUpRight, Route, Signpost, Timer, TreePine, Zap } from "lucide-react";
import type { Activity, Plan } from "@/lib/model";

export const activityIcons = { run: Zap, walk: Footprints, hike: Mountain, road: Bike, gravel: Route, mtb: TreePine };
export const templateIcons = [Zap, TreePine, Mountain, Timer, Route, MoveUpRight, Bike, Bike, Mountain, Signpost];

export function BrandMark({ size = 24 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M2 19 9.8 5l5.1 8.6 2.9-4.5L22 19H2Z" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/><path d="m7.2 9.7 2.6 1.5 2.3-1.5" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round"/></svg>;
}

const traces: Record<Plan["shape"], string> = {
  loop: "M14 37C4 22 19 8 40 8c25 0 34 28 12 32-14 3-23-1-38-3Z",
  return: "M11 36Q20 14 38 23T62 9M12 39Q25 19 39 26T64 13",
  point: "M10 37c11-20 22-4 34-18S55 8 64 8",
  eight: "M37 24C25 4 8 5 8 24s17 19 29 0S66 5 66 24 49 43 37 24Z",
  flexible: "M10 37Q22 13 35 25Q48 38 64 8",
};

export function ShapeTrace({ shape }: { shape: Plan["shape"] }) {
  return <svg viewBox="0 0 74 48" aria-hidden="true"><path d={traces[shape]} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeDasharray={shape === "flexible" ? "4 4" : undefined}/><circle cx={shape === "eight" ? 37 : shape === "loop" ? 14 : 10} cy={shape === "eight" ? 24 : 37} r="3" fill="currentColor"/></svg>;
}

const slopes = ["M2 19H59", "M2 20 18 17 29 19 43 15 59 17", "M2 21 13 14 21 18 33 7 46 17 59 12", "M2 22 14 10 23 19 39 2 50 14 59 8", "M2 22 16 19 29 13 42 7 59 2", "M2 21 17 13 29 18 44 4 59 10"];

export function HillTrace({ index }: { index: number }) {
  return <svg viewBox="0 0 61 25" aria-hidden="true"><path d={slopes[index]} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>;
}
