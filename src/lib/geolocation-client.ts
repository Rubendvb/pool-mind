import { roundCoordinate } from "@/lib/intelligence/coords";
import type { City } from "@/lib/intelligence";
import { BROWSER_PLACE_NAME_ORIGIN } from "@/lib/security/headers";

/** Saved as the label only when the place's name can't be found */
export const DEVICE_LOCATION_LABEL = "Local marcado pelo aparelho";

/** Beyond this (e.g. a computer located by its IP) it could be another city's weather */
export const MAX_ACCURACY_M = 10_000;

const TIMEOUT_MS = 15_000;
/** The browser's timeout only starts after the permission: this one also covers an ignored prompt */
export const PROMPT_TIMEOUT_MS = 60_000;

// Free, keyless API. Its fair use policy only allows this exact use: called by the
// browser (never by the server) with the position the device has just given (never a
// saved one). https://www.bigdatacloud.com/docs/article/fair-use-policy-for-free-client-side-reverse-geocoding-api
// The origin is in the CSP connect-src (src/lib/security/headers.ts)
const PLACE_NAME_URL = `${BROWSER_PLACE_NAME_ORIGIN}/data/reverse-geocode-client`;
const PLACE_NAME_TIMEOUT_MS = 4000;

/** Name of the place; null = unavailable (the position is still worth saving) */
async function fetchPlaceName(latitude: number, longitude: number): Promise<string | null> {
  try {
    const params = new URLSearchParams({
      latitude: String(latitude),
      longitude: String(longitude),
      localityLanguage: "pt",
    });
    const res = await fetch(`${PLACE_NAME_URL}?${params}`, {
      signal: AbortSignal.timeout(PLACE_NAME_TIMEOUT_MS),
      credentials: "omit",
      referrerPolicy: "no-referrer",
    });
    if (!res.ok) return null;
    // The answer's validation (zod) loads only here, not with every page that has the form
    const { parsePlaceName } = await import("@/lib/intelligence/weather");
    return parsePlaceName(await res.json());
  } catch {
    return null;
  }
}

// GeolocationPositionError codes
const PERMISSION_DENIED = 1;
const TIMEOUT = 3;

/**
 * One approximate reading of the device's position, rounded to ~1 km here (the
 * exact one never leaves the device), with the name of the place. Call it only from a click (it asks for
 * permission). An ignored permission prompt ends in an error after PROMPT_TIMEOUT_MS.
 */
export function getDeviceLocation(): Promise<City | { error: string }> {
  // Browsers only allow it on HTTPS or localhost (not on http://192.168…)
  if (!window.isSecureContext) {
    return Promise.resolve({ error: "A localização só funciona em endereço seguro (https). Busque a cidade pelo nome." });
  }
  if (!("geolocation" in navigator)) {
    return Promise.resolve({ error: "Este navegador não informa a localização. Busque a cidade pelo nome." });
  }
  return new Promise((resolve) => {
    // A late answer after this resolves nothing (a promise settles once)
    const giveUp = setTimeout(
      () => resolve({ error: "Sem resposta da localização. Tente de novo ou busque a cidade pelo nome." }),
      PROMPT_TIMEOUT_MS
    );
    navigator.geolocation.getCurrentPosition(
      async ({ coords }) => {
        clearTimeout(giveUp);
        if (coords.accuracy > MAX_ACCURACY_M) {
          resolve({ error: "A localização deste aparelho está imprecisa demais. Busque a cidade pelo nome." });
          return;
        }
        const latitude = roundCoordinate(coords.latitude);
        const longitude = roundCoordinate(coords.longitude);
        const label = (await fetchPlaceName(latitude, longitude)) ?? DEVICE_LOCATION_LABEL;
        resolve({ label, latitude, longitude });
      },
      ({ code }) => {
        clearTimeout(giveUp);
        resolve({
          error:
            code === PERMISSION_DENIED
              ? "Sem permissão para usar a localização. Libere nas configurações do navegador e do aparelho ou busque a cidade pelo nome."
              : code === TIMEOUT
                ? "A localização demorou demais. Tente de novo ou busque a cidade pelo nome."
                : "Não foi possível obter a localização. Confira se ela está ligada no aparelho ou busque a cidade pelo nome.",
        });
      },
      { enableHighAccuracy: false, timeout: TIMEOUT_MS, maximumAge: 0 }
    );
  });
}
