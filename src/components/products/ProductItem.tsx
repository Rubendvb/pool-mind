import Link from "next/link";
import type { Product, ProductCategory } from "@/types";
import { ProductFormButton } from "./ProductFormButton";
import { DeleteProductButton } from "./DeleteProductButton";
import { ToggleProductButton } from "./ToggleProductButton";
import { calcStockValue, formatCurrency } from "@/lib/finance";
import { formatDay, isLowStock, stockValue, type StockLot } from "@/lib/erp";
import { DEPLETION_SOON_DAYS, depletionText, type Depletion } from "@/lib/intelligence";
import { getCatalogItem } from "@/lib/chemistry/catalog";

const CATEGORY_LABELS: Record<ProductCategory, string> = {
  chlorine: "Cloro",
  ph_up: "pH+",
  ph_down: "pH-",
  alkalinity_up: "Alcalinidade",
  algaecide: "Algicida",
  clarifier: "Clarificante",
  stabilizer: "Estabilizante",
  hardness_up: "Dureza",
  other: "Outro",
};

const CATEGORY_ICONS: Record<ProductCategory, string> = {
  chlorine: "⚗️",
  ph_up: "🔼",
  ph_down: "🔽",
  alkalinity_up: "⚖️",
  algaecide: "🦠",
  clarifier: "💧",
  stabilizer: "🔒",
  hardness_up: "💎",
  other: "📦",
};

type ItemStatus = "ok" | "low" | "soon" | "expired" | "inactive";

const STATUS_COLORS: Record<ItemStatus, string> = {
  ok: "bg-status-ok/20 text-status-ok",
  low: "bg-status-warning/20 text-status-warning",
  soon: "bg-status-warning/20 text-status-warning",
  expired: "bg-status-danger/20 text-status-danger",
  inactive: "bg-white/10 text-ocean-400",
};

const STATUS_LABELS: Record<ItemStatus, string> = {
  ok: "✓ OK",
  low: "⚠ Estoque baixo",
  soon: "⏳ Vence em breve",
  expired: "✖ Vencido",
  inactive: "Inativo",
};

interface Props {
  product: Product;
  /** Lots with stock of this product (empty when the stock isn't tracked) */
  lots: StockLot[];
  expiry: { expired: boolean; soon: boolean };
  /** Stock forecast by average use (Fase 15); absent = not enough history */
  forecast?: Depletion;
  /** false for technicians looking at the company's stock */
  canManage?: boolean;
}

export function ProductItem({ product, lots, expiry, forecast, canManage = true }: Props) {
  const status: ItemStatus = !product.is_active
    ? "inactive"
    : expiry.expired
      ? "expired"
      : isLowStock(product)
        ? "low"
        : expiry.soon
          ? "soon"
          : "ok";
  const value = product.quantity !== null ? (lots.length ? stockValue(product, lots) : calcStockValue(product)) : null;
  const categoryLabel = CATEGORY_LABELS[product.category as ProductCategory] ?? product.category;
  const categoryIcon = CATEGORY_ICONS[product.category as ProductCategory] ?? "📦";

  return (
    <div className={`glass p-4 flex gap-3 items-start ${!product.is_active ? "opacity-60" : ""}`}>
      {/* Icon */}
      <span className="text-2xl mt-0.5 flex-shrink-0">{categoryIcon}</span>

      {/* Content */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="font-semibold text-white text-sm truncate">{product.name}</span>
          <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${STATUS_COLORS[status]}`}>
            {STATUS_LABELS[status]}
          </span>
        </div>

        <div className="flex items-center gap-3 mt-1 flex-wrap">
          <span className="text-xs text-ocean-400">{categoryLabel}</span>
          {product.concentration !== null && (
            <span className="text-xs text-ocean-400">{product.concentration}%</span>
          )}
          {getCatalogItem(product.catalog_key) && (
            <span
              title={`Vinculado a: ${getCatalogItem(product.catalog_key)!.name}`}
              className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full border border-status-ok/30 bg-status-ok/10 text-status-ok"
            >
              ✓ fórmula exata
            </span>
          )}
          {product.quantity !== null && (
            <span className="text-xs text-ocean-300 font-medium">
              {product.quantity} {product.unit} restante{product.quantity !== 1 ? "s" : ""}
            </span>
          )}
          {product.manufacturer && (
            <span className="text-xs text-ocean-400/70">{product.manufacturer}</span>
          )}
        </div>

        {product.quantity === null && product.expiration_date && (
          <p className="text-xs text-ocean-400 mt-0.5">Validade: {formatDay(product.expiration_date)}</p>
        )}
        {forecast && (
          <p
            className={`text-xs mt-0.5 ${forecast.days !== null && forecast.days <= DEPLETION_SOON_DAYS ? "text-status-warning" : "text-ocean-300"}`}
          >
            <span aria-hidden>⏱ </span>{depletionText(forecast)} pelo uso médio
          </p>
        )}
        {value !== null && (
          <p className="text-xs text-ocean-300/80 mt-0.5">Valor em estoque: {formatCurrency(value)}</p>
        )}
        <Link
          href={`/produtos/${product.id}`}
          className="inline-block mt-1 py-1 text-xs text-ocean-200 underline"
        >
          Estoque{lots.length > 1 ? ` (${lots.length} lotes)` : ""}
          {" "}<span className="sr-only">de {product.name}</span>
        </Link>
      </div>

      {/* Actions */}
      {canManage && <div className="flex items-center gap-1 flex-shrink-0">
        <ToggleProductButton productId={product.id} isActive={product.is_active} />
        <ProductFormButton product={product} />
        <DeleteProductButton productId={product.id} productName={product.name} />
      </div>}
    </div>
  );
}
