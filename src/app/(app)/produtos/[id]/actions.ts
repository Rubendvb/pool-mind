"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { convertQuantity } from "@/lib/finance";
import { idSchema, parse, parseForm } from "@/lib/validation/common";
import { lotAdjustSchema, lotLabelSchema, stockEntrySchema } from "@/lib/validation/schemas";
import { log } from "@/lib/logger";
import { dbErrorMessage } from "@/lib/supabase/errors";

// Stock (Fase 14). Every change goes through a database function that checks
// the permission (owner, or admin of the company) and writes the movement.

function revalidateStock() {
  revalidatePath("/produtos", "layout");
  revalidatePath("/pro", "layout");
  revalidatePath("/");
}

function stockError(action: string, userId: string, error: { code?: string; message: string }) {
  log({ level: "error", action, userId, error: error.message });
  if (error.code === "PGRST202") return { error: "Recurso indisponível: aplique a migration 019_erp.sql." };
  return { error: dbErrorMessage(error) };
}

export async function addStockEntry(productId: string, formData: FormData) {
  const id = parse(idSchema, productId);
  if (!id.ok) return { error: id.error };
  const input = parseForm(stockEntrySchema, formData);
  if (!input.ok) return { error: input.error };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Não autenticado" };

  const { data: product } = await supabase.from("products").select("unit").eq("id", id.data).maybeSingle();
  if (!product) return { error: "Produto não encontrado" };
  const quantity = convertQuantity(input.data.quantity, input.data.unit, product.unit);
  if (quantity === null) {
    return { error: `Não é possível converter ${input.data.unit} para ${product.unit} (massa e volume são incompatíveis).` };
  }

  const { error } = await supabase.rpc("add_stock_entry", {
    p_product_id: id.data,
    p_quantity: quantity,
    p_unit: product.unit,
    p_lot_code: input.data.lot_code,
    p_expires_at: input.data.expires_at,
    p_total_cost: input.data.total_cost,
    p_idempotency_key: input.data.idempotency_key,
  });
  if (error) return stockError("addStockEntry", user.id, error);
  revalidateStock();
}

/** Physical count or write-off: sets what is left in the lot (in the lot's unit) */
export async function adjustLot(lotId: string, formData: FormData) {
  const id = parse(idSchema, lotId);
  if (!id.ok) return { error: id.error };
  const input = parseForm(lotAdjustSchema, formData);
  if (!input.ok) return { error: input.error };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Não autenticado" };

  const { error } = await supabase.rpc("adjust_lot", {
    p_lot_id: id.data,
    p_counted: input.data.counted,
    p_reason: input.data.reason,
  });
  if (error) return stockError("adjustLot", user.id, error);
  revalidateStock();
}

/** Fixes the code/expiry typed on a lot (the quantity never changes here) */
export async function updateLotLabel(lotId: string, formData: FormData) {
  const id = parse(idSchema, lotId);
  if (!id.ok) return { error: id.error };
  const input = parseForm(lotLabelSchema, formData);
  if (!input.ok) return { error: input.error };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Não autenticado" };

  const { data, error } = await supabase.from("inventory_lots").update(input.data).eq("id", id.data).select("id");
  if (error) return stockError("updateLotLabel", user.id, error);
  if (!data?.length) return { error: "Lote não encontrado ou sem permissão" };
  revalidateStock();
}

/** Back to "no stock control": the lots are emptied, the history stays */
export async function stopStockTracking(productId: string) {
  const id = parse(idSchema, productId);
  if (!id.ok) return { error: id.error };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Não autenticado" };

  const { error } = await supabase.rpc("stop_stock_tracking", { p_product_id: id.data });
  if (error) return stockError("stopStockTracking", user.id, error);
  revalidateStock();
}
