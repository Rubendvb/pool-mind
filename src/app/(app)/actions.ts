"use server";
import { createClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import { log } from "@/lib/logger";
import { applyProduct } from "@/lib/supabase/applications";
import { requirePoolAccess } from "@/lib/supabase/access";
import { idSchema, parse } from "@/lib/validation/common";
import { applicationSchema, poolVolumeSchema } from "@/lib/validation/schemas";
import { dbErrorMessage } from "@/lib/supabase/errors";

export async function confirmProductApplication(
  productId: string,
  quantityUsed: number,
  unit: string,
  measurementId: string | null,
  notes: string | null,
  idempotencyKey: string
): Promise<{ id: string } | { error: string }> {
  const input = parse(applicationSchema, {
    productId, quantityUsed, unit, measurementId, notes, idempotencyKey,
  });
  if (!input.ok) return { error: input.error };
  const app = input.data;

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Não autenticado" };

  const result = await applyProduct(supabase, app);
  if ("error" in result) {
    log({ level: "error", action: "confirmProductApplication", userId: user.id, productId, quantityUsed, error: result.error });
    return { error: result.error };
  }
  revalidatePath("/");
  revalidatePath("/insights");
  revalidatePath("/produtos", "layout");
  revalidatePath("/pro", "layout");
  return { id: result.id };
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
  const access = await requirePoolAccess(supabase, id.data, "manage");
  if (!access.ok) return { error: access.error };

  const { error } = await supabase.from("pools").update({ volume }).eq("id", id.data);

  if (error) return { error: dbErrorMessage(error) };

  revalidatePath("/");
  revalidatePath("/insights");
  revalidatePath("/medicoes");
}
