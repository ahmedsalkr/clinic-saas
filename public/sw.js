importScripts("/clinic-precache-manifest.js");

const BUILD_ID = self.__CLINIC_BUILD_ID__;
if (!BUILD_ID) {
  throw new Error("The offline manifest is missing its build ID.");
}

const CACHE_NAME = `clinic-offline-${BUILD_ID}`;
const API_CACHE_NAME = `clinic-api-${BUILD_ID}`;
const PRECACHE_ROUTES = self.__CLINIC_PRECACHE_ROUTES__;
const PRECACHE_ASSETS = self.__CLINIC_PRECACHE_ASSETS__;
const FALLBACK_ROUTES = ["/offline.html", "/"];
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
    (url.origin === self.location.origin &&
      (url.pathname.startsWith("/api/") || url.pathname === "/api")) ||
    url.pathname.startsWith("/rest/v1/") ||
    url.pathname.startsWith("/rpc/")
  );
}

async function createScopedApiCacheKey(request) {
  if (request.method !== "GET") return null;

  const clinicId = request.headers.get("x-clinic-id");
  const authorization = request.headers.get("authorization");
  if (!clinicId || !authorization) return null;

  const keyMaterial = new TextEncoder().encode(
    `${clinicId}\u0000${authorization}\u0000${request.url}`,
  );
  const digest = await crypto.subtle.digest("SHA-256", keyMaterial);
  const hash = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");

  return new Request(
    new URL(`/__clinic_api_cache__/${hash}`, self.location.origin),
  );
}

async function networkFirstApiRequest(request) {
  const cacheKey = await createScopedApiCacheKey(request);
  let response;

  try {
    response = await fetch(request);
  } catch (error) {
    if (cacheKey) {
      const cache = await caches.open(API_CACHE_NAME);
      const cachedResponse = await cache.match(cacheKey);
      if (cachedResponse) return cachedResponse;
    }
    throw error;
  }

  const clinicId = request.headers.get("x-clinic-id");
  if (
    cacheKey &&
    response.ok &&
    response.headers.get("x-offline-cache") === "true" &&
    response.headers.get("x-clinic-id") === clinicId
  ) {
    const cache = await caches.open(API_CACHE_NAME);
    try {
      await cache.put(cacheKey, response.clone());
    } catch (error) {
      console.error("Unable to cache the scoped API response.", error);
    }
  }

  return response;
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
              (cacheName.startsWith("clinic-offline-") &&
                cacheName !== CACHE_NAME) ||
              (cacheName.startsWith("clinic-api-") &&
                cacheName !== API_CACHE_NAME),
          )
          .map((cacheName) => caches.delete(cacheName)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);

  if (request.method !== "GET") {
    if (isApiRequest(url)) {
      event.respondWith(fetch(request));
    }
    return;
  }

  if (isApiRequest(url)) {
    event.respondWith(networkFirstApiRequest(request));
    return;
  }

  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        const pathname = normalizePath(url.pathname);
        const cachedPage = await cache.match(
          new URL(pathname, self.location.origin),
        );
        if (cachedPage) return cachedPage;

        try {
          return await fetch(request);
        } catch (error) {
          for (const fallbackRoute of FALLBACK_ROUTES) {
            const fallback = await cache.match(
              new URL(fallbackRoute, self.location.origin),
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
    url.pathname.startsWith("/_next/static/") ||
    STATIC_ASSET_PATTERN.test(url.pathname)
  ) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        const cachedAsset = await cache.match(request, { ignoreSearch: true });
        if (cachedAsset) return cachedAsset;

        const response = await fetch(request);
        if (response.ok) {
          await cache.put(request, response.clone());
        }
        return response;
      })(),
    );
  }
});
