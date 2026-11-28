"use client";

import { useEffect, useState } from "react";
import { ArrowDownToLine, ChevronDown } from "lucide-react";

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

export function OfflineRegistration() {
  useEffect(() => {
    if (!("serviceWorker" in navigator) || process.env.NODE_ENV !== "production") return;
    let canceled = false;
    navigator.serviceWorker.register("/wayform-worker.js").then(() => navigator.serviceWorker.ready).then(registration => {
      if (canceled) return;
      const assets = performance.getEntriesByType("resource").map(entry => entry.name);
      registration.active?.postMessage({ type: "CACHE_SHELL_ASSETS", urls: assets });
    }).catch(() => {});
    return () => { canceled = true; };
  }, []);

  useEffect(() => {
    const receive = (event: Event) => {
      event.preventDefault();
      window.wayformInstall = event as InstallEvent;
      window.dispatchEvent(new Event("wayform-install-ready"));
    };
    window.addEventListener("beforeinstallprompt", receive);
    return () => window.removeEventListener("beforeinstallprompt", receive);
  }, []);
  return null;
}

declare global {
  interface Window { wayformInstall?: InstallEvent }
}

export function InstallPanel() {
  const [prompt, setPrompt] = useState<InstallEvent | undefined>();
  useEffect(() => {
    const show = () => setPrompt(window.wayformInstall);
    show();
    window.addEventListener("wayform-install-ready", show);
    return () => window.removeEventListener("wayform-install-ready", show);
  }, []);
  return <details className="stage-disclosure"><summary><ArrowDownToLine size={17}/> Install Wayform <ChevronDown size={16}/></summary><div className="field-stack">
    {prompt && <button type="button" className="button primary" onClick={async () => {
      await prompt.prompt();
      await prompt.userChoice;
      delete window.wayformInstall;
      setPrompt(undefined);
    }}>Install app</button>}
    <p className="muted">On iPhone, open Wayform in Safari, then choose Share → Add to Home Screen. On supported desktop and Android browsers, use Install in the browser menu.</p>
    <p className="muted">After opening Wayform online, you can reopen saved route information offline on this device. Maps, search and new routing need a connection.</p>
  </div></details>;
}
