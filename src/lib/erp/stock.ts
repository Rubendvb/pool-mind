// Stock helpers (Fase 14). Pure: the database owns the numbers (migration 019);
// these only classify and pick what to show.

import { calcApplicationCost } from "@/lib/finance";
import type { Product } from "@/types";

/** Low-stock threshold when the product has no min_quantity: 1 kg/L or 500 g/ml */
export function lowStockThreshold(product: Pick<Product, "unit" | "min_quantity">): number {
  if (product.min_quantity !== null && product.min_quantity !== undefined) return product.min_quantity;
  return product.unit === "kg" || product.unit === "L" ? 1 : 500;
}

/** Untracked products (quantity null) are never low */
export function isLowStock(product: Pick<Product, "unit" | "min_quantity" | "quantity">): boolean {
  return product.quantity !== null && product.quantity <= lowStockThreshold(product);
}

export const EXPIRING_SOON_DAYS = 30;

export type ExpiryStatus = "none" | "ok" | "soon" | "expired";

/** `today` and `expiresAt` are YYYY-MM-DD; the expiry day itself is still valid */
export function expiryStatus(expiresAt: string | null, today: string): ExpiryStatus {
  if (!expiresAt) return "none";
  if (expiresAt < today) return "expired";
  const days = (Date.parse(`${expiresAt}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000;
  return days <= EXPIRING_SOON_DAYS ? "soon" : "ok";
}

export interface StockLot {
  id: string;
  product_id: string;
  lot_code: string | null;
  expires_at: string | null;
  unit: string;
  initial_quantity: number;
  quantity: number;
  unit_cost: number | null;
  created_at: string;
}

/**
 * Order in which apply_product_usage consumes the lots (same as the SQL):
 * valid lots first, the soonest expiry first, no expiry after them, expired last.
 */
export function sortLotsForUse<T extends Pick<StockLot, "expires_at" | "created_at" | "id">>(lots: T[], today: string): T[] {
  const rank = (l: T) => (l.expires_at !== null && l.expires_at < today ? 1 : 0);
  return [...lots].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (a.expires_at ?? "9999-12-31").localeCompare(b.expires_at ?? "9999-12-31") ||
      a.created_at.localeCompare(b.created_at) ||
      a.id.localeCompare(b.id)
  );
}

/** Products with stock in a lot that already expired / expires soon */
export function expiryAlerts(
  products: Pick<Product, "id" | "quantity" | "expiration_date">[],
  lots: Pick<StockLot, "product_id" | "quantity" | "expires_at">[],
  today: string
): { expired: Set<string>; soon: Set<string> } {
  const expired = new Set<string>();
  const soon = new Set<string>();
  const add = (id: string, date: string | null) => {
    const status = expiryStatus(date, today);
    if (status === "expired") expired.add(id);
    if (status === "soon") soon.add(id);
  };
  for (const p of products) {
    const own = lots.filter((l) => l.product_id === p.id && l.quantity > 0);
    // Untracked products (or migration 019 missing) only have their own date
    if (own.length) own.forEach((l) => add(p.id, l.expires_at));
    else if (p.quantity === null || p.quantity > 0) add(p.id, p.expiration_date);
  }
  return { expired, soon };
}

/** Value of the remaining stock (lot cost, then product price). null = some part has no price */
export function stockValue(product: Product, lots: Pick<StockLot, "quantity" | "unit_cost" | "unit">[]): number | null {
  let total = 0;
  for (const lot of lots) {
    if (lot.quantity <= 0) continue;
    const value =
      lot.unit_cost !== null ? lot.quantity * lot.unit_cost : calcApplicationCost(lot.quantity, lot.unit, product);
    if (value === null) return null;
    total += value;
  }
  return Math.round(total * 100) / 100;
}

/**
 * Products used for a pool's doses. In a company's pool its staff uses the
 * company's stock; while the company has no active product, their own (as before
 * Fase 14). Anywhere else only the user's own products: company stock is never
 * suggested for a personal or shared pool. RLS already hides what isn't theirs.
 */
export function productsForPool(products: Product[], poolOrganizationId: string | null | undefined): Product[] {
  if (poolOrganizationId) {
    const company = products.filter((p) => p.organization_id === poolOrganizationId);
    if (company.some((p) => p.is_active)) return company;
  }
  return products.filter((p) => !p.organization_id);
}
