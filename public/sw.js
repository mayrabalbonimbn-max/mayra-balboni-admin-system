const VERSION = "mayra-balboni-pwa-v4";
const STATIC_CACHE = `${VERSION}-static`;
const PUBLIC_PAGE_CACHE = `${VERSION}-public-pages`;

const STATIC_ASSETS = [
  "/",
  "/offline.html",
  "/offline-private.html",
  "/favicon.png",
  "/apple-touch-icon.png",
  "/og-image.jpg",
  "/manifest.webmanifest",
  "/pwa/icon.svg",
  "/pwa/icon-192.png",
  "/pwa/icon-512.png",
  "/pwa/icon-maskable-512.png"
];

const PRIVATE_PATHS = [
  "/api",
  "/admin",
  "/contrato",
  "/cliente",
  "/galeria",
  "/uploads",
  "/webhooks"
];

const PRIVATE_HOSTS = ["contrato.mayrabalboni.com.br", "galeria.mayrabalboni.com.br"];
const PRIVATE_EXTENSIONS = [".pdf", ".zip", ".sql", ".dump"];

const isSameOrigin = (url) => url.origin === self.location.origin;

const isPrivateUrl = (url) => {
  const pathname = url.pathname.toLowerCase();
  return PRIVATE_HOSTS.includes(url.hostname) ||
    PRIVATE_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`)) ||
    PRIVATE_EXTENSIONS.some((ext) => pathname.endsWith(ext));
};

const hasAuthHeaders = (request) =>
  request.headers.has("Authorization") ||
  request.headers.has("X-Access-Token") ||
  request.headers.has("X-Gallery-Token");

const isWriteMethod = (request) => !["GET", "HEAD"].includes(request.method);

const privateOfflineResponse = async (request) => {
  if (request.mode === "navigate") {
    const cached = await caches.match("/offline-private.html");
    return cached || new Response("Voce esta offline. Conecte-se novamente para acessar dados privados.", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" }
    });
  }

  return new Response(JSON.stringify({ message: "Voce esta offline. Conecte-se novamente para acessar dados privados." }), {
    status: 503,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
  });
};

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE)
      .then((cache) => cache.addAll(STATIC_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => !key.startsWith(VERSION)).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "MAYRA_BALBONI_CLEAR_RUNTIME_CACHES") {
    event.waitUntil(
      Promise.all([caches.delete(PUBLIC_PAGE_CACHE)])
    );
  }
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);

  if (!isSameOrigin(url)) return;

  if (isWriteMethod(request) || hasAuthHeaders(request) || isPrivateUrl(url)) {
    event.respondWith(fetch(request, { cache: "no-store" }).catch(() => privateOfflineResponse(request)));
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const clone = response.clone();
            caches.open(PUBLIC_PAGE_CACHE).then((cache) => cache.put(request, clone));
          }
          return response;
        })
        .catch(async () => {
          const cached = await caches.match(request);
          return cached || caches.match("/offline.html");
        })
    );
    return;
  }

  if (["script", "style", "font", "image"].includes(request.destination)) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const network = fetch(request).then((response) => {
          if (response.ok) {
            const clone = response.clone();
            caches.open(STATIC_CACHE).then((cache) => cache.put(request, clone));
          }
          return response;
        });
        return cached || network;
      })
    );
  }
});
