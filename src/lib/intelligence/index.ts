// Intelligence (Fase 15) — pure domain. Nothing here changes a dose.
export * from "./references";
export { calcTrend, trendValueAt, type Trend, type TrendKind, type TrendPoint } from "./trend";
export { depletionText, forecastAll, forecastDepletion, type ConsumptionRow, type Depletion } from "./depletion";
export {
  parseCities,
  parseForecast,
  parsePlaceName,
  roundCoordinate,
  weatherAlerts,
  type City,
  type ForecastDay,
  type WeatherAlert,
} from "./weather";
