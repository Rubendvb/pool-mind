"use server";
import { createClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import { log } from "@/lib/logger";
import { idSchema, parse, parseForm } from "@/lib/validation/common";
import { measurementSchema, newMeasurementSchema } from "@/lib/validation/schemas";
import { isOwnPhotoPath } from "@/lib/photos";

type Client = Awaited<ReturnType<typeof createClient>>;

// measurements don't have user_id — ownership is verified through the user's pools
async function userPoolIds(supabase: Client, userId: string): Promise<string[]> {
  const { data } = await supabase.from("pools").select("id").eq("user_id", userId);
  return (data ?? []).map((p) => p.id);
}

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

  const poolIds = await userPoolIds(supabase, user.id);
  if (poolIds.length === 0) return { error: "Piscina não encontrada" };

  const { error } = await supabase
    .from("measurements")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", parsedId.data)
    .in("pool_id", poolIds);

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

  const poolIds = await userPoolIds(supabase, user.id);
  if (poolIds.length === 0) return { error: "Piscina não encontrada" };

  const { measured_at, ...values } = input.data;

  const { error } = await supabase
    .from("measurements")
    .update({ ...values, ...(measured_at ? { measured_at } : {}) })
    .eq("id", parsedId.data)
    .in("pool_id", poolIds);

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

  const { pool_volume, measured_at, image_path, ...values } = input.data;

  // Only accept a photo uploaded into the user's own Storage folder
  if (image_path !== null && !isOwnPhotoPath(image_path, user.id)) {
    return { error: "Foto inválida. Envie a imagem novamente." };
  }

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
    image_url: image_path,
    ...(measured_at ? { measured_at } : {}),
  });

  if (error) {
    log({ level: "error", action: "addMeasurement", userId: user.id, poolId, error: error.message });
    return { error: error.message };
  }

  revalidateMeasurementViews();
}
