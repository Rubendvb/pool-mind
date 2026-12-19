"use server";
import { createClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import { log } from "@/lib/logger";
import { idSchema, parse, parseForm } from "@/lib/validation/common";
import { measurementSchema, newMeasurementSchema } from "@/lib/validation/schemas";
import { isOwnPhotoPath } from "@/lib/photos";
import { requirePoolAccess } from "@/lib/supabase/access";
import { dbErrorMessage } from "@/lib/supabase/errors";

type Client = Awaited<ReturnType<typeof createClient>>;

// measurements don't have user_id — access is checked on their pool (own or
// shared with 'write'). Returns the pool id or an error.
async function writableMeasurementPool(
  supabase: Client,
  measurementId: string
): Promise<{ poolId: string } | { error: string }> {
  const { data } = await supabase.from("measurements").select("pool_id").eq("id", measurementId).maybeSingle();
  if (!data) return { error: "Medição não encontrada" };
  const access = await requirePoolAccess(supabase, data.pool_id, "write");
  if (!access.ok) return { error: access.error };
  return { poolId: data.pool_id };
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

  const pool = await writableMeasurementPool(supabase, parsedId.data);
  if ("error" in pool) return { error: pool.error };

  const { error } = await supabase
    .from("measurements")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", parsedId.data)
    .eq("pool_id", pool.poolId);

  if (error) {
    log({ level: "error", action: "deleteMeasurement", userId: user.id, measurementId: id, error: error.message });
    return { error: dbErrorMessage(error) };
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

  const pool = await writableMeasurementPool(supabase, parsedId.data);
  if ("error" in pool) return { error: pool.error };

  const { measured_at, ...values } = input.data;

  const { error } = await supabase
    .from("measurements")
    .update({ ...values, ...(measured_at ? { measured_at } : {}) })
    .eq("id", parsedId.data)
    .eq("pool_id", pool.poolId);

  if (error) {
    log({ level: "error", action: "editMeasurement", userId: user.id, measurementId: id, error: error.message });
    return { error: dbErrorMessage(error) };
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

  const access = await requirePoolAccess(supabase, parsedPoolId.data, "write");
  if (!access.ok) return { error: access.error };

  // The new-measurement form lets the user adjust the current water volume
  // (e.g. pool partially drained) before dosages are calculated. Volume is an
  // attribute of the pool: only its managers change it.
  const { data: pool } = await supabase.from("pools").select("volume").eq("id", parsedPoolId.data).maybeSingle();
  if (!pool) return { error: "Piscina não encontrada" };
  if (pool.volume !== pool_volume) {
    if (access.access !== "manage") {
      return { error: "Só quem administra a piscina pode alterar o volume. Mantenha o volume atual." };
    }
    const { error: poolError } = await supabase
      .from("pools")
      .update({ volume: pool_volume })
      .eq("id", parsedPoolId.data);
    if (poolError) return { error: dbErrorMessage(poolError) };
  }

  const { error } = await supabase.from("measurements").insert({
    pool_id: parsedPoolId.data,
    ...values,
    image_url: image_path,
    ...(measured_at ? { measured_at } : {}),
  });

  if (error) {
    log({ level: "error", action: "addMeasurement", userId: user.id, poolId, error: error.message });
    return { error: dbErrorMessage(error) };
  }

  revalidateMeasurementViews();
}
