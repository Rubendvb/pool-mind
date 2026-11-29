// Thresholds of the intelligence features (Fase 15). None comes from a standard
// for pools: they are references — validar. They only change texts and alerts,
// never a dose.

export const INTELLIGENCE_REFS_VERSION = "2026.11-ref";

/** Trend: what is needed before saying anything */
export const TREND_WINDOW_DAYS = 30;
export const TREND_MIN_POINTS = 4;
export const TREND_MIN_SPAN_DAYS = 7;
/** Weekly change below this share of the ideal range's width = stable */
export const TREND_STABLE_FRACTION = 0.1;
/** Scatter around the line above this share of the width = irregular, not stable */
export const TREND_NOISE_FRACTION = 0.25;
/** The line must explain at least this share of the variation to be a trend */
export const TREND_MIN_R2 = 0.5;

/** Stock forecast */
export const DEPLETION_WINDOW_DAYS = 90;
export const DEPLETION_MIN_OBSERVED_DAYS = 14;
export const DEPLETION_MIN_USE_DAYS = 3;
/** Beyond this the forecast says "more than N days" */
export const DEPLETION_MAX_DAYS = 180;
export const DEPLETION_SOON_DAYS = 14;

/** Weather. UV 8+ is "very high" in the WHO scale; the others are references */
export const HOT_DAY_C = 32;
export const HIGH_UV = 8;
export const HEAVY_RAIN_MM = 20;
