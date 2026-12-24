/* SWEEO offline shell. Production data and authentication requests bypass caches. */
const CACHE_NAME = "sweeo-shell-v46";
const LEGACY_PWA_KEY = "./pwa.js";
const SHELL = [
  "./", "./index.html", "./style.css?v=warehouse-1", "./theme.js?v=zh-TW-1", "./pwa.js?v=3", "./app.js?v=warehouse-1",
  "./realtime-lifecycle.js?v=1", "./i18n.js?v=warehouse-1", "./i18n-zh-TW.js?v=warehouse-1",
  "./delivery-note.js?v=print-2", "./delivery-pdf.js?v=1", "./scanner.js?v=phase-5-3", "./manual.js?v=3", "./dispatch-view.js?v=void-line-1", "./price-list.js?v=3", "./customers.js?v=1", "./stock-value.js?v=1", "./stock-count.js?v=5", "./production-orders.js?v=1", "./line-item-change.js?v=1", "./similar-items.js?v=1", "./warehouse-map.js?v=1", "./warehouse-3d.js?v=1", "./warehouse.js?v=1", "./product-images.js?v=3", "./repeat-order.js?v=1", "./lazy-lib.js?v=2", "./micro-ux.js?v=7", "./config.js",
  "./site.webmanifest", "./assets/sweeo-logo.png", "./assets/app-icon-192.png",
  "./assets/app-icon-512.png", "./assets/apple-touch-icon.png"
];

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE_NAME).then(async cache => {
    const upgradingLegacyWorker = Boolean(await cache.match(LEGACY_PWA_KEY));
    await cache.addAll(SHELL);
    if (upgradingLegacyWorker) await self.skipWaiting();
  }));
});

self.addEventListener("activate", event => {
  event.waitUntil(Promise.all([
    caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith("sweeo-shell-") && key !== CACHE_NAME).map(key => caches.delete(key)))),
    caches.open(CACHE_NAME).then(cache => cache.delete(LEGACY_PWA_KEY))
  ]).then(() => self.clients.claim()));
});

self.addEventListener("message", event => {
  if (event.data?.type === "SKIP_WAITING") self.skipWaiting();
});

function isProductionData(url) {
  return url.hostname.endsWith(".supabase.co") || /\/(rest|auth|functions|realtime|storage)\/v\d\//.test(url.pathname);
}

self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin || isProductionData(url) || url.searchParams.has("check")) return;   // ?check= is the ↻ version check

  event.respondWith(fetch(request).then(response => {
    if (response.ok && response.type === "basic") {
      const cacheKey = request.mode === "navigate" ? new Request("./index.html") : request;
      const copy = response.clone();   // before the page starts reading the body, or the copy fails
      event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.put(cacheKey, copy)));
    }
    return response;
  }).catch(async () => {
    if (request.mode === "navigate") return caches.match("./index.html");
    return caches.match(request);
  }));
});
