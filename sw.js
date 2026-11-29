/* Arabic Vocab Quest service worker
   - audio/*.mp3: cache-first (cached after first play or via Settings → Download all audio), serves Range requests from cache
   - HTML/navigation, manifest, icons: network-first with a 4 s timeout → cached copy (never pins a stale index.html) */
const PAGE_CACHE = "arvq-page-v1", AUDIO_CACHE = "arvq-audio-v1";
self.addEventListener("install", e => { self.skipWaiting(); e.waitUntil(caches.open(PAGE_CACHE).then(c => c.addAll(["./", "manifest.webmanifest", "icons/icon-192.png", "icons/icon.svg"])).catch(() => {})); });
self.addEventListener("activate", e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== PAGE_CACHE && k !== AUDIO_CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
async function withRange(req, full) {
  const range = req.headers.get("range"); if (!range) return full;
  const buf = await full.arrayBuffer(), m = /bytes=(\d*)-(\d*)/.exec(range) || [];
  const size = buf.byteLength, start = m[1] ? +m[1] : 0, end = Math.min(m[2] ? +m[2] : size - 1, size - 1);
  return new Response(buf.slice(start, end + 1), { status: 206, headers: { "Content-Type": "audio/mpeg", "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": String(end - start + 1), "Accept-Ranges": "bytes" } });
}
self.addEventListener("fetch", e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname.includes("/audio/") && url.pathname.endsWith(".mp3")) {
    e.respondWith((async () => {
      const cache = await caches.open(AUDIO_CACHE), key = url.origin + url.pathname;
      let hit = await cache.match(key);
      if (!hit) { const r = await fetch(key, { cache: "no-cache" }); if (!r.ok) return r; await cache.put(key, r.clone()); hit = r; }
      return withRange(req, hit.clone());
    })().catch(() => fetch(req)));
    return;
  }
  if (req.mode === "navigate" || url.pathname.endsWith("/") || url.pathname.endsWith(".html") || url.pathname.endsWith(".webmanifest") || url.pathname.includes("/icons/")) {
    const key = url.origin + url.pathname, isCheck = url.searchParams.has("build");
    e.respondWith((async () => {
      const cached = async () => (await caches.match(key)) || (await caches.match(url.origin + url.pathname.replace(/[^/]*$/, "")));
      const net = fetch(url.href, { cache: "no-cache", credentials: "same-origin" }).then(r => {
        if (r.ok && !isCheck) { const c = r.clone(); caches.open(PAGE_CACHE).then(cache => cache.put(key, c)).catch(() => {}); }
        return r;
      });
      if (isCheck) return net.catch(() => new Response("", { status: 504 }));
      const first = await Promise.race([net.catch(() => null), new Promise(res => setTimeout(res, 4000, "timeout"))]);
      if (first && first !== "timeout" && first.ok) return first;
      return (await cached()) || (first && first !== "timeout" ? first : net.catch(() => new Response("Offline", { status: 503 })));
    })());
  }
});
