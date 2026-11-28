/* The offline cache stores the public app shell. Route data stays in this device's local storage. */
const cacheName = "wayform-shell-v3";
const isStatic = url => url.origin === self.location.origin && url.pathname.startsWith("/_next/static/");
const isAsset = url => isStatic(url) || ["/wayform-192.png", "/wayform-512.png", "/manifest.webmanifest"].includes(url.pathname);

async function warmShell() {
  const cache = await caches.open(cacheName);
  const document = await fetch("/", { cache: "reload" });
  if (!document.ok) throw new Error("Wayform is temporarily unavailable.");
  const markup = await document.clone().text();
  await cache.put("/", document);
  const assets = [...new Set([...markup.matchAll(/["'](\/_next\/static\/[^"'\s\\<>]+)/g)].map(match => match[1]))];
  await Promise.allSettled([...assets, "/wayform-192.png", "/wayform-512.png", "/manifest.webmanifest"].map(asset => cache.add(asset)));
}

self.addEventListener("install", event => event.waitUntil(warmShell().then(() => self.skipWaiting())));
self.addEventListener("activate", event => event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith("wayform-shell-") && key !== cacheName).map(key => caches.delete(key)))).then(() => self.clients.claim())));
self.addEventListener("message", event => {
  if (event.data?.type !== "CACHE_SHELL_ASSETS" || !Array.isArray(event.data.urls)) return;
  const urls = event.data.urls.slice(0, 100).flatMap(value => {
    try { const url = new URL(value, self.location.origin); return isStatic(url) ? [url.href] : []; }
    catch { return []; }
  });
  event.waitUntil(caches.open(cacheName).then(cache => Promise.allSettled(urls.map(url => cache.match(url).then(match => match ?? cache.add(url))))));
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;
  if (request.mode === "navigate" && url.pathname === "/") {
    event.respondWith((async () => {
      const cache = await caches.open(cacheName);
      try {
        const response = await fetch(request);
        if (response.ok) { await cache.put("/", response.clone()); return response; }
        return await cache.match("/") ?? response;
      } catch {
        return await cache.match("/") ?? Response.error();
      }
    })());
  } else if (isAsset(url)) {
    event.respondWith((async () => {
      const cache = await caches.open(cacheName);
      const hit = await cache.match(request);
      if (hit) return hit;
      const response = await fetch(request);
      if (response.ok) await cache.put(request, response.clone());
      return response;
    })());
  }
});
