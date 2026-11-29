import { HEAVY_RAIN_MM, HIGH_UV, HOT_DAY_C, weatherAlerts, type ForecastDay } from "@/lib/intelligence";
import { fetchForecast } from "@/lib/weather/openMeteo";
import { getTodayBrazil } from "@/lib/utils/date";

interface Props {
  latitude: number;
  longitude: number;
  label: string;
}

const ICONS = { sun: "☀️", rain: "🌧️" } as const;

/** "dom., 29/11" (the date only, no timezone shift) */
function dayLabel(date: string): string {
  return new Intl.DateTimeFormat("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit", timeZone: "UTC" }).format(
    new Date(`${date}T12:00:00Z`)
  );
}

function dayText(d: ForecastDay): string {
  const parts: string[] = [];
  if (d.maxTemp !== null) parts.push(`máx. ${Math.round(d.maxTemp)} °C`);
  if (d.uv !== null) parts.push(`UV ${Math.round(d.uv)}`);
  if (d.rainMm !== null) {
    parts.push(`chuva ${Math.round(d.rainMm)} mm${d.rainChance !== null ? ` (${Math.round(d.rainChance)}%)` : ""}`);
  }
  return parts.join(" · ") || "sem dados";
}

/** Forecast and reminders to measure (Fase 15). It never changes a dose. */
export async function WeatherCard({ latitude, longitude, label }: Props) {
  const today = getTodayBrazil();
  // A cached answer may still bring yesterday
  const days = ((await fetchForecast(latitude, longitude)) ?? []).filter((d) => d.date >= today);
  if (days.length === 0) return null;
  const alerts = weatherAlerts(days, today);

  return (
    <section className="glass p-4 flex flex-col gap-2">
      <h2 className="text-xs font-semibold text-ocean-400 uppercase tracking-wider">Clima em {label}</h2>
      {alerts.map((a) => (
        <p key={a.kind} className="text-xs text-status-warning">
          <span aria-hidden>{ICONS[a.kind]} </span>
          <strong>{a.dates.map(dayLabel).join(" e ")}:</strong> {a.text}
        </p>
      ))}
      <ul className="flex flex-col gap-1">
        {days.map((d) => (
          <li key={d.date} className="flex justify-between gap-3 text-xs">
            <span className="text-ocean-300">{dayLabel(d.date)}</span>
            <span className="text-white text-right">{dayText(d)}</span>
          </li>
        ))}
      </ul>
      <p className="text-[11px] text-ocean-400">
        Alertas a partir de {HOT_DAY_C} °C, UV {HIGH_UV} ou {HEAVY_RAIN_MM} mm de chuva (referência — validar). Não mudam as
        doses. Dados resumidos de{" "}
        <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer" className="underline">Open-Meteo</a>{" "}
        (<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer" className="underline">CC BY 4.0</a>).
      </p>
    </section>
  );
}
