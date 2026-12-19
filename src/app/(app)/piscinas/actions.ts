"use server";
import { cookies } from "next/headers";
import { redirect, RedirectType } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { ACTIVE_POOL_COOKIE } from "@/lib/supabase/queries/pools";
import { requirePoolAccess } from "@/lib/supabase/access";
import { setActivePoolCookie } from "@/lib/supabase/activePool";
import { idSchema, optionalIdSchema, parse, parseForm } from "@/lib/validation/common";
import { citySearchSchema, poolLocationSchema, poolSchema } from "@/lib/validation/schemas";
import { fetchCities } from "@/lib/weather/openMeteo";
import type { City } from "@/lib/intelligence";
import { log } from "@/lib/logger";
import { dbErrorMessage } from "@/lib/supabase/errors";
import { isOwnPhotoPath, PHOTO_BUCKET } from "@/lib/photos";

function revalidatePoolViews() {
  // Every page under the (app) layout depends on the active pool
  revalidatePath("/", "layout");
}

export async function createPool(formData: FormData) {
  const input = parseForm(poolSchema, formData);
  if (!input.ok) return { error: input.error };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Não autenticado" };

  // Fase 13: a pool of a company (optionally linked to a client's property).
  // The database checks the role (pools_insert) and that the property is of
  // the same organization (trigger).
  const org = parse(optionalIdSchema, formData.get("organization_id"));
  if (!org.ok) return { error: org.error };
  const property = parse(optionalIdSchema, formData.get("property_id"));
  if (!property.ok) return { error: property.error };

  const { data, error } = await supabase
    .from("pools")
    .insert({
      user_id: user.id,
      ...input.data,
      ...(org.data ? { organization_id: org.data } : {}),
      ...(property.data ? { property_id: property.data } : {}),
    })
    .select("id")
    .single();

  if (error || !data) {
    log({ level: "error", action: "createPool", userId: user.id, error: error?.message });
    return { error: dbErrorMessage(error, "Erro ao criar a piscina") };
  }

  // A newly created pool becomes the active one
  await setActivePoolCookie(data.id);
  revalidatePoolViews();
  return { id: data.id };
}

export async function updatePool(poolId: string, formData: FormData) {
  const id = parse(idSchema, poolId);
  if (!id.ok) return { error: id.error };
  const input = parseForm(poolSchema, formData);
  if (!input.ok) return { error: input.error };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Não autenticado" };
  const access = await requirePoolAccess(supabase, id.data, "manage");
  if (!access.ok) return { error: access.error };

  const { error } = await supabase.from("pools").update(input.data).eq("id", id.data);

  if (error) {
    log({ level: "error", action: "updatePool", userId: user.id, poolId, error: error.message });
    return { error: dbErrorMessage(error) };
  }
  revalidatePoolViews();
}

/** Cities by name, for the weather alerts (Fase 15). Only the typed text leaves the app. */
export async function searchCities(name: string): Promise<{ error: string } | { cities: City[] }> {
  const input = parse(citySearchSchema, name);
  if (!input.ok) return { error: input.error };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Não autenticado" };

  const cities = await fetchCities(input.data);
  return cities ? { cities } : { error: "Não foi possível buscar cidades agora. Tente de novo mais tarde." };
}

/** Saves (or, with null, removes) the pool's city */
export async function setPoolLocation(poolId: string, city: City | null): Promise<{ error: string } | undefined> {
  const id = parse(idSchema, poolId);
  if (!id.ok) return { error: id.error };

  let values: { latitude: number | null; longitude: number | null; location_label: string | null } = {
    latitude: null,
    longitude: null,
    location_label: null,
  };
  if (city !== null) {
    const input = parse(poolLocationSchema, city);
    if (!input.ok) return { error: input.error };
    values = input.data;
  }

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Não autenticado" };
  const access = await requirePoolAccess(supabase, id.data, "manage");
  if (!access.ok) return { error: access.error };

  const { error } = await supabase.from("pools").update(values).eq("id", id.data);
  if (error) {
    log({ level: "error", action: "setPoolLocation", userId: user.id, poolId, error: error.message });
    return { error: "Não foi possível salvar a cidade (a migration 020 foi aplicada?)." };
  }
  revalidatePoolViews();
}

/**
 * Deletes a pool and (via ON DELETE CASCADE) its measurements. Requires the user to
 * type the pool name — an irreversible action shouldn't be one tap away.
 * Storage has no cascade: the caller's own measurement photos are removed too.
 * Photos sent by other members stay (only their owner may delete them).
 */
export async function deletePool(poolId: string, confirmName: string) {
  const id = parse(idSchema, poolId);
  if (!id.ok) return { error: id.error };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Não autenticado" };
  const access = await requirePoolAccess(supabase, id.data, "manage");
  if (!access.ok) return { error: access.error };

  const { data: pool } = await supabase.from("pools").select("id, name").eq("id", id.data).maybeSingle();
  if (!pool) return { error: "Piscina não encontrada" };
  if (confirmName.trim() !== pool.name.trim()) {
    return { error: "Digite o nome da piscina exatamente como aparece para confirmar" };
  }

  // Read before the delete: the measurement rows go with the pool
  const { data: photoRows } = await supabase
    .from("measurements")
    .select("image_url")
    .eq("pool_id", pool.id)
    .not("image_url", "is", null);
  const ownPhotos = (photoRows ?? [])
    .map((row) => row.image_url)
    .filter((path): path is string => !!path && isOwnPhotoPath(path, user.id));

  const { data: deleted, error } = await supabase.from("pools").delete().eq("id", pool.id).select("id");
  if (error || !deleted?.length) {
    log({ level: "error", action: "deletePool", userId: user.id, poolId, error: error?.message });
    return { error: dbErrorMessage(error, "Não foi possível excluir a piscina") };
  }

  if (ownPhotos.length) {
    // Best effort: the pool is already gone; a failure only leaves files behind
    const { error: photoError } = await supabase.storage.from(PHOTO_BUCKET).remove(ownPhotos);
    if (photoError) {
      log({ level: "warn", action: "deletePool.photos", userId: user.id, poolId, count: ownPhotos.length, error: photoError.message });
    }
  }

  const store = await cookies();
  if (store.get(ACTIVE_POOL_COOKIE)?.value === pool.id) store.delete(ACTIVE_POOL_COOKIE);
  revalidatePoolViews();
  // replace: the removed pool's page leaves the history, so "back" does not land on a 404
  redirect("/piscinas", RedirectType.replace);
}

export async function setActivePool(poolId: string) {
  const id = parse(idSchema, poolId);
  if (!id.ok) return { error: id.error };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Não autenticado" };

  // RLS: only pools the user can read (own or shared) are visible
  const { data: pool } = await supabase.from("pools").select("id").eq("id", id.data).maybeSingle();
  if (!pool) return { error: "Piscina não encontrada" };

  await setActivePoolCookie(pool.id);
  revalidatePoolViews();
}

/**
 * Saves in the cookie the pool getPool() already chose when the device had none (or
 * a stale one), so the next pages can start its reads early (forActivePool). Nothing
 * on screen changes: no revalidation.
 */
export async function rememberActivePool(poolId: string): Promise<void> {
  const id = parse(idSchema, poolId);
  if (!id.ok) return;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return;
  // RLS: only pools the user can read (own or shared) are visible
  const { data: pool } = await supabase.from("pools").select("id").eq("id", id.data).maybeSingle();
  if (pool) await setActivePoolCookie(pool.id);
}

/** Leaves a pool shared with the user (removes their own share). */
export async function leavePool(poolId: string) {
  const id = parse(idSchema, poolId);
  if (!id.ok) return { error: id.error };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Não autenticado" };

  const { data: removed, error } = await supabase
    .from("pool_shares")
    .delete()
    .eq("pool_id", id.data)
    .eq("user_id", user.id)
    .select("pool_id");
  if (error) {
    log({ level: "error", action: "leavePool", userId: user.id, poolId, error: error.message });
    return { error: dbErrorMessage(error) };
  }
  if (!removed?.length) {
    return { error: "Esta piscina não foi compartilhada com você (quem administra não pode sair)." };
  }

  const store = await cookies();
  if (store.get(ACTIVE_POOL_COOKIE)?.value === id.data) store.delete(ACTIVE_POOL_COOKIE);
  revalidatePoolViews();
  // replace: the removed pool's page leaves the history, so "back" does not land on a 404
  redirect("/piscinas", RedirectType.replace);
}
