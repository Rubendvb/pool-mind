"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { ACTIVE_POOL_COOKIE } from "@/lib/supabase/queries/pools";
import { requirePoolAccess } from "@/lib/supabase/access";
import { setActivePoolCookie } from "@/lib/supabase/activePool";
import { idSchema, optionalIdSchema, parse, parseForm } from "@/lib/validation/common";
import { poolSchema } from "@/lib/validation/schemas";
import { log } from "@/lib/logger";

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
    return { error: error?.message ?? "Erro ao criar a piscina" };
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
    return { error: error.message };
  }
  revalidatePoolViews();
}

/**
 * Deletes a pool and (via ON DELETE CASCADE) its measurements. Requires the user to
 * type the pool name — an irreversible action shouldn't be one tap away.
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

  const { data: deleted, error } = await supabase.from("pools").delete().eq("id", pool.id).select("id");
  if (error || !deleted?.length) {
    log({ level: "error", action: "deletePool", userId: user.id, poolId, error: error?.message });
    return { error: error?.message ?? "Não foi possível excluir a piscina" };
  }

  const store = await cookies();
  if (store.get(ACTIVE_POOL_COOKIE)?.value === pool.id) store.delete(ACTIVE_POOL_COOKIE);
  revalidatePoolViews();
  redirect("/piscinas");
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
    return { error: error.message };
  }
  if (!removed?.length) {
    return { error: "Esta piscina não foi compartilhada com você (quem administra não pode sair)." };
  }

  const store = await cookies();
  if (store.get(ACTIVE_POOL_COOKIE)?.value === id.data) store.delete(ACTIVE_POOL_COOKIE);
  revalidatePoolViews();
  redirect("/piscinas");
}
