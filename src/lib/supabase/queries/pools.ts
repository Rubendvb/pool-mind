import { cache } from "react";
import { cookies } from "next/headers";
import { createClient } from "../server";

/** Cookie holding the pool the user is currently looking at */
export const ACTIVE_POOL_COOKIE = "active_pool_id";

// cache() deduplica chamadas idênticas dentro do mesmo request.
export const getPools = cache(async () => {
  const supabase = await createClient();
  const { data } = await supabase
    .from("pools")
    .select("*")
    .order("created_at", { ascending: true });
  return data ?? [];
});

/**
 * The active pool: the one saved in the cookie when it still belongs to the user
 * (RLS guarantees getPools only returns their pools), otherwise the oldest one.
 */
export const getPool = cache(async () => {
  const pools = await getPools();
  if (pools.length === 0) return null;
  const activeId = (await cookies()).get(ACTIVE_POOL_COOKIE)?.value;
  return pools.find((p) => p.id === activeId) ?? pools[0];
});
