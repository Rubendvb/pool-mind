import { calcApplicationCost, convertQuantity } from "@/lib/finance";
import type { Product } from "@/types";
import type { createClient } from "./server";
import { dbErrorMessage } from "@/lib/supabase/errors";

type Client = Awaited<ReturnType<typeof createClient>>;

export interface ApplyProductInput {
  productId: string;
  /** Quantity in `unit` (the dose unit, e.g. g) — converted to the stock unit here */
  quantityUsed: number;
  unit: string;
  measurementId: string | null;
  notes: string | null;
  idempotencyKey: string;
}

/**
 * Records a product application through the apply_product_usage RPC (stock debit +
 * append-only log, idempotent by key). Server-side only: converts the quantity to the
 * product's stock unit and computes the cost from the stored price.
 */
export async function applyProduct(
  supabase: Client,
  input: ApplyProductInput
): Promise<{ id: string } | { error: string }> {
  const { data: product } = await supabase
    .from("products")
    .select("*")
    .eq("id", input.productId)
    .is("deleted_at", null)
    .single();

  if (!product) return { error: "Produto não encontrado" };

  // Dosage may be expressed in a different unit than the stock (e.g. g vs kg).
  // The RPC requires the quantity in the product's own unit.
  const stockQuantity = convertQuantity(input.quantityUsed, input.unit, product.unit);
  if (stockQuantity === null) {
    return {
      error: `Não é possível converter ${input.unit} para ${product.unit} (massa e volume são incompatíveis).`,
    };
  }
  if (stockQuantity <= 0) {
    return { error: `Quantidade muito pequena para o estoque em ${product.unit}.` };
  }

  // Cost is computed on the server from the stored price, never trusted from the client
  const cost = calcApplicationCost(input.quantityUsed, input.unit, product as Product);

  const { data, error } = await supabase.rpc("apply_product_usage", {
    p_product_id: input.productId,
    p_quantity_used: stockQuantity,
    p_unit: product.unit,
    p_cost: cost,
    p_measurement_id: input.measurementId,
    p_notes: input.notes,
    p_idempotency_key: input.idempotencyKey,
  });

  if (error || !data) return { error: dbErrorMessage(error, "Erro ao registrar a aplicação") };
  return { id: data };
}
