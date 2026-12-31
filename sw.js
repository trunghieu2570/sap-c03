// Offline shell of the mobile lesson app. The page keeps audio in its own caches (reader.js);
// here the player gets it back, in the byte ranges it asks for. VERSION is filled in by mobile/build_site.py.
const VERSION = "766170e5eb41";
const SHELL = "sap-shell-" + VERSION;
const LESSONS = "sap-lessons";
const FONTS = "sap-fonts";
const FILES = ["./", "app.css", "app.js", "apple-touch-icon.png", "icon-192.png", "icon-512.png", "manifest.webmanifest", "mobile.css", "text.js"];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches
      .open(SHELL)
      .then((c) =>
        Promise.all(
          FILES.map(async (f) => {
            // The version in the address keeps the server's own cache from handing out an older file.
            const res = await fetch(f + "?v=" + VERSION, { cache: "reload" });
            if (!res.ok) throw new Error(f + " answered " + res.status);
            await c.put(f, res);
          })
        )
      )
      .then(() => self.skipWaiting())
  );
});

// Other sites share this origin, so only this app's old shells are removed.
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((n) => n.startsWith("sap-shell-") && n !== SHELL).map((n) => caches.delete(n))))
      .then(() => self.clients.claim())
  );
});

async function keep(name, req, res, match) {
  if (!res.ok && res.type !== "opaque") return;
  const cache = await caches.open(name);
  if (match) await cache.delete(req, { ignoreSearch: true });
  await cache.put(req, res);
}

async function part(req, res) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") || "");
  if (!m || (!m[1] && !m[2])) return res;
  const blob = await res.blob();
  const from = m[1] ? Number(m[1]) : Math.max(0, blob.size - Number(m[2]));
  const to = m[1] && m[2] ? Math.min(Number(m[2]), blob.size - 1) : blob.size - 1;
  if (from > to) return new Response(null, { status: 416, headers: { "Content-Range": "bytes */" + blob.size } });
  return new Response(blob.slice(from, to + 1), {
    status: 206,
    headers: { "Content-Type": "audio/mpeg", "Accept-Ranges": "bytes", "Content-Length": String(to - from + 1), "Content-Range": "bytes " + from + "-" + to + "/" + blob.size },
  });
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  const here = new URL(self.registration.scope);
  if (/^fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)) {
    e.respondWith(
      caches.match(req).then((hit) => {
        if (hit) return hit;
        return fetch(req).then((res) => {
          e.waitUntil(keep(FONTS, req, res.clone()));
          return res;
        });
      })
    );
    return;
  }
  if (url.origin === here.origin && /^\/sap-c03-audio-\d+\/.+\.mp3$/.test(url.pathname)) {
    e.respondWith(caches.match(url.href).then((hit) => (hit ? part(req, hit) : fetch(req))));
    return;
  }
  if (url.origin !== here.origin || !url.pathname.startsWith(here.pathname)) return;
  const path = url.pathname.slice(here.pathname.length);
  if (path === "data/lessons.json") {
    // The list is fresh when online; it names the version of every lesson.
    e.respondWith(
      fetch(req)
        .then((res) => {
          e.waitUntil(keep(LESSONS, req, res.clone()));
          return res;
        })
        .catch(() => caches.match(req))
    );
    return;
  }
  if (path.startsWith("data/")) {
    e.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req)
            .then((res) => {
              e.waitUntil(keep(LESSONS, req, res.clone(), true));
              return res;
            })
            .catch(() => caches.match(req, { ignoreSearch: true }).then((old) => old || Response.error()))
      )
    );
    return;
  }
  e.respondWith(caches.open(SHELL).then((c) => c.match(req.mode === "navigate" ? "./" : req, { ignoreSearch: true })).then((hit) => hit || fetch(req)));
});
