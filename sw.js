const CACHE_NAME = "sach-thanh-v3";
const ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./manifest.json",
  "./icon.svg",
  "./icon-192.png",
  "./icon-512.png",
  "./apple-touch-icon.png",
  "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js",
  "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      cache.addAll(ASSETS.map((u) => new Request(u, { cache: "reload" })))
    )
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

function putCache(req, res) {
  if (res && (res.status === 200 || res.type === "opaque")) {
    const copy = res.clone();
    caches.open(CACHE_NAME).then((c) => c.put(req, copy));
  }
  return res;
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  // File của app: ưu tiên mạng để luôn có bản mới, mất mạng thì dùng bản đã lưu
  if (url.origin === self.location.origin) {
    event.respondWith(
      fetch(req).then((res) => putCache(req, res)).catch(() =>
        caches.match(req).then((c) => c || caches.match("./index.html"))
      )
    );
    return;
  }

  // Thư viện PDF.js, font: ưu tiên bản đã lưu
  event.respondWith(
    caches.match(req).then((cached) => cached || fetch(req).then((res) => putCache(req, res)))
  );
});
