// Keep in sync with OFFLINE_CACHE (src/lib/offline/cache.ts)
const CACHE = "pool-mind-v4";

// Local development (localhost or LAN IP): dev chunks keep the same file name when
// their content changes, so caching them would serve stale code. On these hosts the
// SW clears every cache, unregisters itself and reloads the open tabs.
const IS_DEV_HOST =
  /^(localhost|127\.0\.0\.1|\[::1\]|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)$/.test(
    self.location.hostname
  );

// Páginas shell pré-cacheadas na instalação
const PRECACHE = ["/", "/produtos", "/medicoes", "/tarefas", "/insights", "/configuracoes", "/pro"];

// Páginas com valores da empresa (só dono/admin): sempre da rede
const NO_STORE = ["/pro/financeiro", "/pro/orcamentos"];

// ─── Ciclo de vida ──────────────────────────────────────────────────────────

self.addEventListener("install", (event) => {
  if (IS_DEV_HOST) {
    self.skipWaiting();
    return;
  }
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  if (IS_DEV_HOST) {
    event.waitUntil(
      caches
        .keys()
        .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
        .then(() => self.registration.unregister())
        .then(() => self.clients.matchAll({ type: "window" }))
        .then((clients) => Promise.all(clients.map((c) => c.navigate(c.url))))
    );
    return;
  }
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
      )
      // Navigation preload: the page request leaves while the SW is still starting
      // (on phones a sleeping SW can take a few hundred ms to wake up)
      .then(() => self.registration.navigationPreload?.enable())
      .then(() => self.clients.claim())
  );
});

// ─── Fetch ──────────────────────────────────────────────────────────────────

self.addEventListener("fetch", (event) => {
  if (IS_DEV_HOST) return;
  const { request } = event;

  // Ignora requisições não-GET e cross-origin
  if (request.method !== "GET" || !request.url.startsWith(self.location.origin)) return;

  const url = new URL(request.url);
  // A page this SW doesn't cache still answers with the navigation preload (when it
  // is on), otherwise the browser would cancel it and ask the server a second time
  const networkOnly = () => {
    if (request.mode === "navigate") {
      event.respondWith(Promise.resolve(event.preloadResponse).then((preloaded) => preloaded || fetch(request)));
    }
  };

  // API routes e Supabase: network-only (sem cache — dados ao vivo)
  if (url.pathname.startsWith("/api/") || url.hostname.includes("supabase")) return networkOnly();

  // Financeiro e orçamentos da empresa: nunca guardados no aparelho
  if (NO_STORE.some((p) => url.pathname === p || url.pathname.startsWith(p + "/"))) return networkOnly();

  // Assets estáticos do Next.js: cache-first (imutáveis com hash no nome)
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((res) => {
          const clone = res.clone();
          caches.open(CACHE).then((c) => c.put(request, clone));
          return res;
        });
      })
    );
    return;
  }

  // RSC / Next data: straight to the network, without passing through the SW (never
  // cached, so there was no offline copy to fall back on). Offline, the router falls
  // back to a full page load, which the navigation branch below serves from the cache
  if (url.pathname.startsWith("/_next/") || url.searchParams.has("_rsc")) return;

  // Navegação de página: network-first com fallback no cache
  if (request.mode === "navigate") {
    event.respondWith(
      Promise.resolve(event.preloadResponse)
        .then((preloaded) => preloaded || fetch(request))
        .then((res) => {
          const clone = res.clone();
          caches.open(CACHE).then((c) => c.put(request, clone));
          return res;
        })
        .catch(async () => {
          const cached = await caches.match(request);
          return cached ?? (await caches.match("/"));
        })
    );
    return;
  }
});

// ─── Push notifications ─────────────────────────────────────────────────────

self.addEventListener("push", (event) => {
  const data = event.data?.json() ?? {};
  event.waitUntil(
    self.registration.showNotification(data.title ?? "Pool Mind", {
      body: data.body ?? "",
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      tag: data.tag ?? "pool-mind",
      data: { url: data.url ?? "/" },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((list) => {
        const existing = list.find((c) => c.url.includes(self.location.origin));
        if (existing) return existing.focus();
        return clients.openWindow(event.notification.data.url);
      })
  );
});
