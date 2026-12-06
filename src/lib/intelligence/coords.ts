// Kept apart from weather.ts (which validates API answers with zod) so the browser can
// round a position without downloading the validation library

/** ~1 km: enough for a forecast, doesn't point to a home */
export const roundCoordinate = (n: number) => Math.round(n * 100) / 100;
