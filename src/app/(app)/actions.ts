"use server";
import { createClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import { log } from "@/lib/logger";
import { calcApplicationCost, convertQuantity } from "@/lib/finance";
import type { Product } from "@/types";
import { idSchema, parse, parseForm } from "@/lib/validation/common";
import { applicationSchema, createPoolSchema, poolVolumeSchema } from "@/lib/validation/schemas";

export async function confirmProductApplication(
  productId: string,
  quantityUsed: number,
  unit: string,
  measurementId: string | null,
  notes: string | null,
  idempotencyKey: string
) {
  const input = parse(applicationSchema, {
    productId, quantityUsed, unit, measurementId, notes, idempotencyKey,
  });
  if (!input.ok) return { error: input.error };
  const app = input.data;

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Não autenticado" };

  const { data: product } = await supabase
    .from("products")
    .select("*")
    .eq("id", app.productId)
    .is("deleted_at", null)
    .single();

  if (!product) return { error: "Produto não encontrado" };

  // Dosage may be expressed in a different unit than the stock (e.g. g vs kg).
  // The RPC requires the quantity in the product's own unit.
  const stockQuantity = convertQuantity(app.quantityUsed, app.unit, product.unit);
  if (stockQuantity === null) {
    return {
      error: `Não é possível converter ${app.unit} para ${product.unit} (massa e volume são incompatíveis).`,
    };
  }

  if (stockQuantity <= 0) {
    return { error: `Quantidade muito pequena para o estoque em ${product.unit}.` };
  }

  // Cost is computed on the server from the stored price, never trusted from the client
  const cost = calcApplicationCost(app.quantityUsed, app.unit, product as Product);

  const { error } = await supabase.rpc("apply_product_usage", {
    p_product_id: app.productId,
    p_quantity_used: stockQuantity,
    p_unit: product.unit,
    p_cost: cost,
    p_measurement_id: app.measurementId,
    p_notes: app.notes,
    p_idempotency_key: app.idempotencyKey,
  });

  if (error) {
    log({ level: "error", action: "confirmProductApplication", userId: user.id, productId, quantityUsed, error: error.message });
    return { error: error.message };
  }
  revalidatePath("/");
  revalidatePath("/insights");
  revalidatePath("/produtos");
}

export async function updatePoolVolume(poolId: string, rawVolume: number) {
  const id = parse(idSchema, poolId);
  if (!id.ok) return { error: id.error };
  const parsed = parse(poolVolumeSchema, rawVolume);
  if (!parsed.ok) return { error: parsed.error };
  const volume = parsed.data;

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Não autenticado" };

  const { error } = await supabase
    .from("pools")
    .update({ volume })
    .eq("id", poolId)
    .eq("user_id", user.id);

  if (error) return { error: error.message };

  revalidatePath("/");
  revalidatePath("/insights");
  revalidatePath("/medicoes");
}

export async function createPool(formData: FormData) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Não autenticado" };

  const input = parseForm(createPoolSchema, formData);
  if (!input.ok) return { error: input.error };

  const { error } = await supabase.from("pools").insert({ user_id: user.id, ...input.data });

  if (error) return { error: error.message };
  revalidatePath("/");
}
