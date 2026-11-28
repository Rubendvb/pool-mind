"use server";
import { createClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import { log } from "@/lib/logger";
import { idSchema, parse, parseForm } from "@/lib/validation/common";
import { measurementSchema, newMeasurementSchema } from "@/lib/validation/schemas";

function revalidateMeasurementViews() {
  revalidatePath("/medicoes");
  revalidatePath("/");
  revalidatePath("/insights");
}

export async function deleteMeasurement(id: string) {
  const parsedId = parse(idSchema, id);
  if (!parsedId.ok) return { error: parsedId.error };

  const supabase = await createClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Não autenticado" };

  // measurements don't have user_id — ownership is verified through the pool
  const { data: pool } = await supabase
    .from("pools")
    .select("id")
    .eq("user_id", user.id)
    .single();

  if (!pool) return { error: "Piscina não encontrada" };

  const { error } = await supabase
    .from("measurements")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", parsedId.data)
    .eq("pool_id", pool.id);

  if (error) {
    log({ level: "error", action: "deleteMeasurement", userId: user.id, measurementId: id, error: error.message });
    return { error: error.message };
  }

  revalidateMeasurementViews();
}

export async function editMeasurement(id: string, formData: FormData) {
  const parsedId = parse(idSchema, id);
  if (!parsedId.ok) return { error: parsedId.error };
  const input = parseForm(measurementSchema, formData);
  if (!input.ok) return { error: input.error };

  const supabase = await createClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Não autenticado" };

  // Verify pool ownership first — measurements don't have user_id directly.
  const { data: pool } = await supabase
    .from("pools")
    .select("id")
    .eq("user_id", user.id)
    .single();

  if (!pool) return { error: "Piscina não encontrada" };

  const { measured_at, ...values } = input.data;

  const { error } = await supabase
    .from("measurements")
    .update({ ...values, ...(measured_at ? { measured_at } : {}) })
    .eq("id", parsedId.data)
    .eq("pool_id", pool.id);

  if (error) {
    log({ level: "error", action: "editMeasurement", userId: user.id, measurementId: id, error: error.message });
    return { error: error.message };
  }

  revalidateMeasurementViews();
}

export async function addMeasurement(poolId: string, formData: FormData) {
  const parsedPoolId = parse(idSchema, poolId);
  if (!parsedPoolId.ok) return { error: parsedPoolId.error };
  const input = parseForm(newMeasurementSchema, formData);
  if (!input.ok) return { error: input.error };

  const supabase = await createClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Não autenticado" };

  const { pool_volume, measured_at, ...values } = input.data;

  // The new-measurement form lets the user adjust the current water volume
  // (e.g. pool partially drained) before dosages are calculated.
  const { error: poolError } = await supabase
    .from("pools")
    .update({ volume: pool_volume })
    .eq("id", parsedPoolId.data)
    .eq("user_id", user.id);

  if (poolError) return { error: poolError.message };

  const { error } = await supabase.from("measurements").insert({
    pool_id: parsedPoolId.data,
    ...values,
    ...(measured_at ? { measured_at } : {}),
  });

  if (error) {
    log({ level: "error", action: "addMeasurement", userId: user.id, poolId, error: error.message });
    return { error: error.message };
  }

  revalidateMeasurementViews();
}
