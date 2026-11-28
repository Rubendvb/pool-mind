"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { ACTIVE_POOL_COOKIE } from "@/lib/supabase/queries/pools";
import { idSchema, parse, parseForm } from "@/lib/validation/common";
import { poolSchema } from "@/lib/validation/schemas";
import { log } from "@/lib/logger";

const ONE_YEAR = 60 * 60 * 24 * 365;

async function setActiveCookie(poolId: string) {
  (await cookies()).set(ACTIVE_POOL_COOKIE, poolId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: ONE_YEAR,
  });
}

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

  const { data, error } = await supabase
    .from("pools")
    .insert({ user_id: user.id, ...input.data })
    .select("id")
    .single();

  if (error || !data) {
    log({ level: "error", action: "createPool", userId: user.id, error: error?.message });
    return { error: error?.message ?? "Erro ao criar a piscina" };
  }

  // A newly created pool becomes the active one
  await setActiveCookie(data.id);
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

  const { error } = await supabase
    .from("pools")
    .update(input.data)
    .eq("id", id.data)
    .eq("user_id", user.id);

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

  const { data: pool } = await supabase
    .from("pools")
    .select("id, name")
    .eq("id", id.data)
    .eq("user_id", user.id)
    .single();

  if (!pool) return { error: "Piscina não encontrada" };
  if (confirmName.trim() !== pool.name.trim()) {
    return { error: "Digite o nome da piscina exatamente como aparece para confirmar" };
  }

  const { error } = await supabase.from("pools").delete().eq("id", pool.id).eq("user_id", user.id);
  if (error) {
    log({ level: "error", action: "deletePool", userId: user.id, poolId, error: error.message });
    return { error: error.message };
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

  // Only accept pools the user owns (RLS also enforces this on read)
  const { data: pool } = await supabase
    .from("pools")
    .select("id")
    .eq("id", id.data)
    .eq("user_id", user.id)
    .single();
  if (!pool) return { error: "Piscina não encontrada" };

  await setActiveCookie(pool.id);
  revalidatePoolViews();
}
