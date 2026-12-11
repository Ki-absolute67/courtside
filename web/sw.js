// Courtside service worker: the site works offline, ESPN data falls back to the last copy seen.
const VERSION = "courtside-1.1.2";
const SHELL = ["./", "index.html", "popup.js", "popup.css", "theme.js", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png", "icons/favicon-32.png", "icons/icon.svg"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

const save = (req, res) => { const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); };

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  // Live stats and the site itself: network first, so scores are current and a new version of
  // the site shows up on the next visit; the saved copy is used when offline.
  if (url.hostname.endsWith("api.espn.com") || url.origin === location.origin) {
    e.respondWith(
      fetch(req)
        .then(res => { if (res.ok) save(req, res); return res; })
        .catch(() => caches.match(req, { ignoreSearch: true })
          .then(hit => hit || (req.mode === "navigate" ? caches.match("index.html") : Response.error())))
    );
    return;
  }

  // Fonts, team logos and headshots rarely change: serve from cache, refresh in the background.
  if (/fonts\.(googleapis|gstatic)\.com|espncdn\.com/.test(url.hostname)) {
    e.respondWith(
      caches.match(req).then(hit => {
        const net = fetch(req)
          .then(res => { if (res.ok || res.type === "opaque") save(req, res); return res; })
          .catch(() => hit || Response.error());
        return hit || net;
      })
    );
  }
});
