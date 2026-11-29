import { roundCoordinate, type City } from "@/lib/intelligence";

/** Saved as the label: there is no reverse geocoding (it would need the position) */
export const DEVICE_LOCATION_LABEL = "Local marcado pelo aparelho";

/** Beyond this (e.g. a computer located by its IP) it could be another city's weather */
export const MAX_ACCURACY_M = 10_000;

const TIMEOUT_MS = 15_000;

// GeolocationPositionError codes
const PERMISSION_DENIED = 1;
const TIMEOUT = 3;

/**
 * One approximate reading of the device's position, rounded to ~1 km here: the
 * exact one never leaves the device. Call it only from a click (it asks for
 * permission). It may never resolve if the person ignores the prompt.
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
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (coords.accuracy > MAX_ACCURACY_M) {
          resolve({ error: "A localização deste aparelho está imprecisa demais. Busque a cidade pelo nome." });
          return;
        }
        resolve({
          label: DEVICE_LOCATION_LABEL,
          latitude: roundCoordinate(coords.latitude),
          longitude: roundCoordinate(coords.longitude),
        });
      },
      ({ code }) =>
        resolve({
          error:
            code === PERMISSION_DENIED
              ? "Sem permissão para usar a localização. Libere nas configurações do navegador e do aparelho ou busque a cidade pelo nome."
              : code === TIMEOUT
                ? "A localização demorou demais. Tente de novo ou busque a cidade pelo nome."
                : "Não foi possível obter a localização. Confira se ela está ligada no aparelho ou busque a cidade pelo nome.",
        }),
      { enableHighAccuracy: false, timeout: TIMEOUT_MS, maximumAge: 0 }
    );
  });
}
