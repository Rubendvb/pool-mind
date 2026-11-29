// Must match CACHE in public/sw.js: pages stored here are served by the
// service worker's navigation fallback when the device is offline.
export const OFFLINE_CACHE = "pool-mind-v4";

/** Stores the HTML of same-origin pages for offline use (no-op without Cache API / SW) */
export async function cachePages(urls: string[]): Promise<number> {
  if (typeof caches === "undefined" || !navigator.serviceWorker?.controller) return 0;
  const cache = await caches.open(OFFLINE_CACHE);
  let ok = 0;
  await Promise.all(
    urls.map(async (url) => {
      try {
        const res = await fetch(url, { credentials: "same-origin", headers: { Accept: "text/html" } });
        // A redirect to /login means the session expired: don't cache the login page under this URL
        if (res.ok && !res.redirected) {
          await cache.put(url, res);
          ok++;
        }
      } catch {
        /* offline or blocked: keep whatever is cached */
      }
    })
  );
  return ok;
}
