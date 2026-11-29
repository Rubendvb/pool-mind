import { expiryAlerts, isLowStock, type StockLot } from "@/lib/erp";
import type { Depletion } from "@/lib/intelligence";
import { getTodayBrazil } from "@/lib/utils/date";
import type { Product } from "@/types";
import { ProductItem } from "./ProductItem";

/** Alerts shared by the page header (shopping list) and the list */
export function stockAlerts(products: Product[], lots: StockLot[]) {
  const expiry = expiryAlerts(products, lots, getTodayBrazil());
  return {
    expiry,
    lowStock: products.filter(isLowStock),
    expiringSoon: products.filter((p) => expiry.soon.has(p.id)),
    expired: products.filter((p) => expiry.expired.has(p.id)),
  };
}

const names = (list: Product[]) => list.map((p) => p.name).join(", ");
const count = (n: number) => `${n} produto${n > 1 ? "s" : ""}`;

/** Stock list with the alerts on top (personal and company stock) */
export function ProductList({
  products,
  lots,
  alerts,
  forecasts,
  canManage = true,
}: {
  products: Product[];
  lots: StockLot[];
  alerts: ReturnType<typeof stockAlerts>;
  forecasts: Map<string, Depletion>;
  canManage?: boolean;
}) {
  const { lowStock, expiringSoon, expired, expiry } = alerts;
  return (
    <>
      {(lowStock.length > 0 || expiringSoon.length > 0 || expired.length > 0) && (
        <div className="glass border border-status-warning/30 rounded-2xl px-4 py-3 flex flex-col gap-1">
          <p className="text-xs font-semibold text-status-warning"><span aria-hidden>⚠ </span>Atenção</p>
          {expired.length > 0 && (
            <p className="text-xs text-ocean-300">
              {count(expired.length)} com estoque vencido: {names(expired)}. Separe e descarte conforme o rótulo.
            </p>
          )}
          {lowStock.length > 0 && (
            <p className="text-xs text-ocean-300">
              {count(lowStock.length)} com estoque baixo: {names(lowStock)}.
            </p>
          )}
          {expiringSoon.length > 0 && (
            <p className="text-xs text-ocean-300">
              {count(expiringSoon.length)} vencendo em breve: {names(expiringSoon)}.
            </p>
          )}
        </div>
      )}
      {products.map((product) => (
        <ProductItem
          key={product.id}
          product={product}
          lots={lots.filter((l) => l.product_id === product.id)}
          expiry={{ expired: expiry.expired.has(product.id), soon: expiry.soon.has(product.id) }}
          forecast={forecasts.get(product.id)}
          canManage={canManage}
        />
      ))}
    </>
  );
}
