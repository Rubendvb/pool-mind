import { accessError, type PoolAccess } from "@/lib/sharing";
import type { createClient } from "./server";

type Client = Awaited<ReturnType<typeof createClient>>;

/**
 * Server Action guard: the caller's access to a pool, checked by the database
 * (pool_access(), migration 017). Returns a pt-BR error when it isn't enough —
 * otherwise a sharer's UPDATE would silently touch 0 rows under RLS.
 */
export async function requirePoolAccess(
  supabase: Client,
  poolId: string,
  needed: PoolAccess
): Promise<{ ok: true; access: PoolAccess } | { ok: false; error: string }> {
  const { data, error } = await supabase.rpc("pool_access", { p_pool_id: poolId });
  if (error) {
    // Migration 017 not applied yet (function not in the schema cache): the old
    // RLS only shows the user's own pools, so a visible pool is a managed one.
    if (error.code === "PGRST202") {
      const { data: pool } = await supabase.from("pools").select("id").eq("id", poolId).maybeSingle();
      return pool ? { ok: true, access: "manage" } : { ok: false, error: "Piscina não encontrada" };
    }
    return { ok: false, error: "Não foi possível verificar o acesso à piscina." };
  }
  const message = accessError(data, needed);
  if (message) return { ok: false, error: message };
  return { ok: true, access: data! };
}
