/**
 * HTTP security headers for every response (applied in next.config.ts).
 *
 * The CSP's main job is `frame-ancestors 'none'` (no other site can frame the app: clickjacking
 * on the money and team screens) and closing what the app never uses (plugins, <base>, forms
 * posting elsewhere). Scripts still allow 'unsafe-inline': Next.js inlines its bootstrap scripts,
 * and a nonce would need the CSP built in the middleware for every request (pending).
 *
 * Every origin the browser talks to must be listed in connect-src/img-src. Today:
 * - Supabase (auth, data, Storage uploads, signed photo URLs; wss for realtime)
 * - BigDataCloud (place name of the device position, browser only: see geolocation-client.ts)
 * Open-Meteo is called by the server only, so it isn't here.
 */
export const BROWSER_PLACE_NAME_ORIGIN = "https://api.bigdatacloud.net";

export function buildCsp({ supabaseUrl, dev }: { supabaseUrl?: string; dev: boolean }): string {
  let supabase: string[] = [];
  if (supabaseUrl) {
    try {
      const { host, protocol } = new URL(supabaseUrl);
      supabase = [`${protocol}//${host}`, `${protocol === "http:" ? "ws" : "wss"}://${host}`];
    } catch {
      // Invalid URL: leave it out (the app would fail anyway) instead of breaking every page
    }
  }
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    // 'unsafe-eval' only in dev (React's dev tools / Turbopack HMR)
    "script-src": ["'self'", "'unsafe-inline'", ...(dev ? ["'unsafe-eval'"] : [])],
    "style-src": ["'self'", "'unsafe-inline'"],
    // blob: = preview of the photo picked for a measurement
    "img-src": ["'self'", "data:", "blob:", ...supabase.slice(0, 1)],
    "font-src": ["'self'", "data:"],
    "connect-src": ["'self'", ...supabase, BROWSER_PLACE_NAME_ORIGIN, ...(dev ? ["ws:"] : [])],
    "worker-src": ["'self'"],
    "manifest-src": ["'self'"],
    "frame-src": ["'none'"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
  };
  const csp = Object.entries(directives).map(([name, values]) => `${name} ${values.join(" ")}`);
  if (!dev) csp.push("upgrade-insecure-requests");
  return csp.join("; ");
}

export function securityHeaders(opts: { supabaseUrl?: string; dev: boolean }) {
  return [
    { key: "Content-Security-Policy", value: buildCsp(opts) },
    // For old browsers without frame-ancestors
    { key: "X-Frame-Options", value: "DENY" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    // Signed Storage links and invite tokens live in URLs: never send the path to other sites
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    // Location only for the app itself (pool weather); the photo uses the file picker, not the camera API
    { key: "Permissions-Policy", value: "geolocation=(self), camera=(), microphone=(), payment=(), usb=()" },
    ...(opts.dev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=63072000" }]),
  ];
}
