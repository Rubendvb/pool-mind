import { parseCities, parseForecast, type City, type ForecastDay } from "@/lib/intelligence";
import { log } from "@/lib/logger";

// Server-only Open-Meteo client (Fase 15). The default hosts are the FREE API:
// non-commercial use only. With a paid plan, set the URLs given by Open-Meteo
// and OPEN_METEO_API_KEY; the key is never sent to the default hosts.

const FREE_FORECAST_URL = "https://api.open-meteo.com/v1/forecast";
const FREE_GEOCODING_URL = "https://geocoding-api.open-meteo.com/v1/search";
const TIMEOUT_MS = 4000;

function buildUrl(customUrl: string | undefined, freeUrl: string, params: Record<string, string>): URL {
  const url = new URL(customUrl || freeUrl);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  if (customUrl && process.env.OPEN_METEO_API_KEY) url.searchParams.set("apikey", process.env.OPEN_METEO_API_KEY);
  return url;
}

async function getJson(action: string, url: () => URL, revalidate: number): Promise<unknown> {
  try {
    const res = await fetch(url(), { signal: AbortSignal.timeout(TIMEOUT_MS), next: { revalidate } });
    if (!res.ok) {
      log({ level: "warn", action, error: `HTTP ${res.status}` });
      return null;
    }
    return await res.json();
  } catch (e) {
    // The name only: the message could carry the URL (coordinates, key)
    log({ level: "warn", action, error: e instanceof Error ? e.name : "unknown" });
    return null;
  }
}

/** Today and the next two days; null = unavailable */
export async function fetchForecast(latitude: number, longitude: number): Promise<ForecastDay[] | null> {
  const body = await getJson(
    "fetchForecast",
    () =>
      buildUrl(process.env.OPEN_METEO_FORECAST_URL, FREE_FORECAST_URL, {
        latitude: String(latitude),
        longitude: String(longitude),
        daily: "temperature_2m_max,precipitation_sum,precipitation_probability_max,uv_index_max",
        timezone: "America/Sao_Paulo",
        forecast_days: "3",
      }),
    3600
  );
  return parseForecast(body);
}

/** Cities by name; null = unavailable */
export async function fetchCities(name: string): Promise<City[] | null> {
  const body = await getJson(
    "fetchCities",
    () =>
      buildUrl(process.env.OPEN_METEO_GEOCODING_URL, FREE_GEOCODING_URL, {
        name,
        count: "6",
        language: "pt",
        format: "json",
      }),
    86_400
  );
  return parseCities(body);
}
