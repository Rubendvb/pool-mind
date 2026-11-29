import { z } from "zod";
import { HEAVY_RAIN_MM, HIGH_UV, HOT_DAY_C } from "./references";

// ─── Weather (Open-Meteo) ───────────────────────────────────────────────────
// Pure part: reads the API answer and decides the alerts. They are reminders to
// measure and never feed a dose.

export interface ForecastDay {
  /** YYYY-MM-DD, in Brazil's timezone */
  date: string;
  maxTemp: number | null;
  rainMm: number | null;
  rainChance: number | null;
  uv: number | null;
}

const series = z.array(z.number().nullable());
const forecastSchema = z.object({
  daily: z.object({
    time: z.array(z.iso.date()),
    temperature_2m_max: series,
    precipitation_sum: series,
    precipitation_probability_max: series,
    uv_index_max: series,
  }),
});

export function parseForecast(body: unknown): ForecastDay[] | null {
  const result = forecastSchema.safeParse(body);
  if (!result.success) return null;
  const d = result.data.daily;
  return d.time.map((date, i) => ({
    date,
    maxTemp: d.temperature_2m_max[i] ?? null,
    rainMm: d.precipitation_sum[i] ?? null,
    rainChance: d.precipitation_probability_max[i] ?? null,
    uv: d.uv_index_max[i] ?? null,
  }));
}

export interface WeatherAlert {
  kind: "sun" | "rain";
  dates: string[];
  text: string;
}

/** `today` (YYYY-MM-DD): a cached answer may still bring yesterday */
export function weatherAlerts(days: ForecastDay[], today: string): WeatherAlert[] {
  const upcoming = days.filter((d) => d.date >= today);
  const sun = upcoming.filter((d) => (d.maxTemp ?? -Infinity) >= HOT_DAY_C || (d.uv ?? -Infinity) >= HIGH_UV);
  const rain = upcoming.filter((d) => (d.rainMm ?? 0) >= HEAVY_RAIN_MM);
  const alerts: WeatherAlert[] = [];
  if (sun.length) {
    alerts.push({
      kind: "sun",
      dates: sun.map((d) => d.date),
      text: "Calor ou sol forte: o cloro pode acabar mais rápido. Meça o cloro com mais frequência.",
    });
  }
  if (rain.length) {
    alerts.push({
      kind: "rain",
      dates: rain.map((d) => d.date),
      text: "Previsão de chuva forte: ela pode diluir os produtos e trazer sujeira. Meça a água depois da chuva, antes de corrigir.",
    });
  }
  return alerts;
}

// ─── City search ────────────────────────────────────────────────────────────

export interface City {
  label: string;
  latitude: number;
  longitude: number;
}

/** ~1 km: enough for a forecast, doesn't point to a home */
export const roundCoordinate = (n: number) => Math.round(n * 100) / 100;

const geocodingSchema = z.object({
  // Absent when nothing is found
  results: z
    .array(
      z.object({
        name: z.string(),
        latitude: z.number().min(-90).max(90),
        longitude: z.number().min(-180).max(180),
        admin1: z.string().optional(),
        country_code: z.string().optional(),
      })
    )
    .optional(),
});

const placeLabel = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(", ").slice(0, 120);

export function parseCities(body: unknown): City[] | null {
  const result = geocodingSchema.safeParse(body);
  if (!result.success) return null;
  return (result.data.results ?? []).map((r) => ({
    label: placeLabel(r.name, r.admin1, r.country_code),
    latitude: roundCoordinate(r.latitude),
    longitude: roundCoordinate(r.longitude),
  }));
}

const placeSchema = z.object({
  city: z.string().trim().nullish(),
  locality: z.string().trim().nullish(),
  principalSubdivision: z.string().trim().nullish(),
  countryCode: z.string().trim().nullish(),
});

/** "Campinas, São Paulo, BR" from BigDataCloud's answer; null = no city there */
export function parsePlaceName(body: unknown): string | null {
  const result = placeSchema.safeParse(body);
  if (!result.success) return null;
  const { city, locality, principalSubdivision, countryCode } = result.data;
  const name = city || locality;
  return name ? placeLabel(name, principalSubdivision, countryCode) : null;
}
