"use client";
import { useState } from "react";
import { ArrowUpRight, Watch } from "lucide-react";
import { deviceTransfers } from "@/lib/devices";

export function DevicePanel() {
  const [index, setIndex] = useState(0);
  const device = deviceTransfers[index];
  return <section className="settings-group">
    <div className="section-heading"><h2>{device.title}</h2><Watch size={19}/></div>
    <label className="field"><span>Transfer destination</span><select value={index} onChange={event => setIndex(Number(event.target.value))}>{deviceTransfers.map((device, index) => <option key={device.name} value={index}>{device.name}</option>)}</select></label>
    <p className="muted">Transfer a {device.formats.join(", ")} file manually. Import menus and compatibility depend on the device.</p>
    <ol className="numbered">{device.steps.map(step => <li key={step}>{step}</li>)}</ol>
    {device.url && <a className="text-button" href={device.url} target="_blank" rel="noreferrer">Open {device.title} <ArrowUpRight size={15}/></a>}
  </section>;
}
