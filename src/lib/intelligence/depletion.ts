import type { Product } from "@/types";
import { DEPLETION_MAX_DAYS, DEPLETION_MIN_OBSERVED_DAYS, DEPLETION_MIN_USE_DAYS, DEPLETION_WINDOW_DAYS } from "./references";

// ─── Stock forecast ─────────────────────────────────────────────────────────
// Average use in the observed period applied to the current stock. The period
// counts from when the stock started being tracked (at most the window), not
// from the first use: dividing by "first use → today" would count one
// application too many and overstate the use.

/** One row of product_consumption() (migration 020), in the product's current unit */
export interface ConsumptionRow {
  product_id: string;
  unit: string;
  consumed: number;
  use_days: number;
  tracked_since: string;
}

export interface Depletion {
  /** Whole days until the stock ends; null = beyond DEPLETION_MAX_DAYS */
  days: number | null;
  perWeek: number;
  unit: string;
  observedDays: number;
}

/** null = untracked or empty stock, or too little history to estimate */
export function forecastDepletion(
  product: Pick<Product, "id" | "unit" | "quantity">,
  row: ConsumptionRow | undefined,
  now: Date
): Depletion | null {
  if (product.quantity === null || product.quantity <= 0) return null;
  if (!row || row.product_id !== product.id || row.unit !== product.unit) return null;
  if (!(row.consumed > 0) || row.use_days < DEPLETION_MIN_USE_DAYS) return null;

  const tracked = (now.getTime() - Date.parse(row.tracked_since)) / 86_400_000;
  const observed = Math.min(tracked, DEPLETION_WINDOW_DAYS);
  if (!(observed >= DEPLETION_MIN_OBSERVED_DAYS)) return null;

  const perDay = row.consumed / observed;
  const days = Math.floor(product.quantity / perDay);
  return {
    days: days > DEPLETION_MAX_DAYS ? null : days,
    perWeek: perDay * 7,
    unit: product.unit,
    observedDays: Math.floor(observed),
  };
}

/** Forecasts by product id (products without one are left out) */
export function forecastAll(
  products: Pick<Product, "id" | "unit" | "quantity">[],
  rows: ConsumptionRow[],
  now: Date
): Map<string, Depletion> {
  const result = new Map<string, Depletion>();
  for (const p of products) {
    const forecast = forecastDepletion(p, rows.find((r) => r.product_id === p.id), now);
    if (forecast) result.set(p.id, forecast);
  }
  return result;
}

export function depletionText(d: Depletion): string {
  if (d.days === null) return `Dura mais de ${DEPLETION_MAX_DAYS} dias`;
  if (d.days === 0) return "Acaba em menos de 1 dia";
  return `Acaba em ~${d.days} ${d.days === 1 ? "dia" : "dias"}`;
}
