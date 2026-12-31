importScripts("/clinic-precache-manifest.js");

const BUILD_ID = self.__CLINIC_BUILD_ID__;
if (!BUILD_ID) {
  throw new Error("The offline manifest is missing its build ID.");
}

const CACHE_NAME = `clinic-offline-v2-${BUILD_ID}`;
const PRECACHE_ROUTES = self.__CLINIC_PRECACHE_ROUTES__;
const PRECACHE_ASSETS = self.__CLINIC_PRECACHE_ASSETS__;
const FALLBACK_ROUTES = ["/~offline", "/offline.html", "/"];
const STATIC_ASSET_PATTERN =
  /\.(?:avif|bmp|css|eot|gif|ico|jpe?g|js|otf|png|svg|ttf|webp|woff2?)$/i;

if (!Array.isArray(PRECACHE_ROUTES) || !Array.isArray(PRECACHE_ASSETS)) {
  throw new Error("The offline manifest does not contain route and asset lists.");
}

function normalizePath(pathname) {
  return pathname.length > 1 ? pathname.replace(/\/+$/, "") : "/";
}

function isApiRequest(url) {
  return (
    url.origin === self.location.origin &&
    (url.pathname === "/api" || url.pathname.startsWith("/api/"))
  );
}

function isNextFlightRequest(request, url) {
  return (
    url.searchParams.has("_rsc") ||
    url.searchParams.has("__nextDataReq") ||
    url.pathname.startsWith("/_next/data/") ||
    request.headers.has("rsc") ||
    request.headers.has("next-router-state-tree") ||
    request.headers.has("next-router-prefetch")
  );
}

function fetchNetworkOnly(request) {
  return fetch(request, { cache: "no-store" });
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      await cache.addAll(
        [...new Set(PRECACHE_ASSETS)].map(
          (asset) => new URL(asset, self.location.origin).href,
        ),
      );

      for (const route of PRECACHE_ROUTES) {
        const routeUrl = new URL(route, self.location.origin);
        const response = await fetch(routeUrl, { cache: "reload" });
        if (!response.ok) {
          throw new Error(`Unable to precache route ${route}.`);
        }
        await cache.put(routeUrl, response);
      }

      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const cacheNames = await caches.keys();
      await Promise.all(
        cacheNames
          .filter(
            (cacheName) =>
              cacheName.startsWith("clinic-offline-") &&
              cacheName !== CACHE_NAME,
          )
          .map((cacheName) => caches.delete(cacheName)),
      );
      await Promise.all(
        cacheNames
          .filter((cacheName) => cacheName.startsWith("clinic-api-"))
          .map((cacheName) => caches.delete(cacheName)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);

  if (isApiRequest(url)) {
    event.respondWith(fetchNetworkOnly(request));
    return;
  }

  if (url.origin !== self.location.origin) return;

  if (isNextFlightRequest(request, url)) {
    event.respondWith(fetchNetworkOnly(request));
    return;
  }

  if (url.pathname.startsWith("/_next/")) {
    if (!url.pathname.startsWith("/_next/static/")) {
      event.respondWith(fetchNetworkOnly(request));
      return;
    }

    if (request.method !== "GET") return;
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        const cachedAsset = await cache.match(request, { ignoreSearch: true });
        if (cachedAsset) return cachedAsset;

        const response = await fetch(request);
        if (response.ok) await cache.put(request, response.clone());
        return response;
      })(),
    );
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        try {
          const response = await fetch(request);
          const pathname = normalizePath(url.pathname);
          if (response.ok && PRECACHE_ROUTES.includes(pathname)) {
            await cache.put(
              new URL(pathname, self.location.origin),
              response.clone(),
            );
          }
          return response;
        } catch (error) {
          const pathname = normalizePath(url.pathname);
          const cachedPage = await cache.match(
            new URL(pathname, self.location.origin),
            { ignoreSearch: true },
          );
          if (cachedPage) return cachedPage;

          for (const fallbackRoute of FALLBACK_ROUTES) {
            const fallback = await cache.match(
              new URL(fallbackRoute, self.location.origin),
              { ignoreSearch: true },
            );
            if (fallback) return fallback;
          }

          throw error;
        }
      })(),
    );
    return;
  }

  if (
    request.method === "GET" &&
    STATIC_ASSET_PATTERN.test(url.pathname)
  ) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        const cachedAsset = await cache.match(request, { ignoreSearch: true });
        if (cachedAsset) return cachedAsset;

        const response = await fetch(request);
        if (response.ok) await cache.put(request, response.clone());
        return response;
      })(),
    );
  }
});
