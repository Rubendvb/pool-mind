import {
  TREND_MIN_POINTS,
  TREND_MIN_R2,
  TREND_MIN_SPAN_DAYS,
  TREND_NOISE_FRACTION,
  TREND_STABLE_FRACTION,
  TREND_WINDOW_DAYS,
} from "./references";

// ─── Parameter trend ────────────────────────────────────────────────────────
// Least squares over the measurement TIME (readings are irregular, so the point
// index would distort it). It describes what was measured and never forecasts:
// applications and rain change the water at any moment.

const DAY_MS = 86_400_000;

export interface TrendPoint {
  at: string;
  value: number;
}

export type TrendKind = "rising" | "falling" | "stable" | "irregular";

export interface Trend {
  kind: TrendKind;
  perWeek: number;
  points: number;
  /** Line: value = startValue + perDay × days since `startAt` (until `endAt`) */
  startAt: string;
  endAt: string;
  startValue: number;
  perDay: number;
}

/** null = not enough readings in the window to say anything */
export function calcTrend(points: TrendPoint[], range: { min: number; max: number }, now: Date): Trend | null {
  const from = now.getTime() - TREND_WINDOW_DAYS * DAY_MS;
  const used = points
    .map((p) => ({ at: p.at, t: Date.parse(p.at), y: p.value }))
    .filter((p) => Number.isFinite(p.t) && Number.isFinite(p.y) && p.t >= from && p.t <= now.getTime())
    .sort((a, b) => a.t - b.t);
  const width = range.max - range.min;
  if (used.length < TREND_MIN_POINTS || width <= 0) return null;

  const first = used[0];
  const last = used[used.length - 1];
  if ((last.t - first.t) / DAY_MS < TREND_MIN_SPAN_DAYS) return null;

  const xs = used.map((p) => (p.t - first.t) / DAY_MS);
  const n = used.length;
  const meanX = xs.reduce((s, x) => s + x, 0) / n;
  const meanY = used.reduce((s, p) => s + p.y, 0) / n;
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  used.forEach((p, i) => {
    sxx += (xs[i] - meanX) ** 2;
    sxy += (xs[i] - meanX) * (p.y - meanY);
    syy += (p.y - meanY) ** 2;
  });
  const perDay = sxy / sxx;
  const startValue = meanY - perDay * meanX;
  const residual = Math.max(0, syy - perDay * sxy);
  const r2 = syy > 0 ? 1 - residual / syy : 0;
  const scatter = Math.sqrt(residual / n);
  const perWeek = perDay * 7;

  let kind: TrendKind;
  if (Math.abs(perWeek) < TREND_STABLE_FRACTION * width) {
    kind = scatter > TREND_NOISE_FRACTION * width ? "irregular" : "stable";
  } else if (r2 < TREND_MIN_R2) {
    kind = "irregular";
  } else {
    kind = perDay > 0 ? "rising" : "falling";
  }

  return { kind, perWeek, points: n, startAt: first.at, endAt: last.at, startValue, perDay };
}

/** Value of the trend line at a reading; null outside the readings it was built from */
export function trendValueAt(trend: Trend, at: string): number | null {
  const t = Date.parse(at);
  if (!(t >= Date.parse(trend.startAt) && t <= Date.parse(trend.endAt))) return null;
  return trend.startValue + (trend.perDay * (t - Date.parse(trend.startAt))) / DAY_MS;
}
