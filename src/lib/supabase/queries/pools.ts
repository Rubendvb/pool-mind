import { cache } from "react";
import { cookies } from "next/headers";
import { createClient } from "../server";
import { getPersonalOrgId } from "./fieldService";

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
 * The active pool: the one saved in the cookie when the user still has access to
 * it (RLS limits getPools to accessible pools), otherwise the oldest pool of the
 * user's personal organization — a technician sees every pool of the company,
 * and a customer's pool must not become their default — and only then the oldest.
 */
export const getPool = cache(async () => {
  const activeId = (await cookies()).get(ACTIVE_POOL_COOKIE)?.value;
  // Without a cookie the personal organization is needed too: ask for both at once
  const [pools] = await Promise.all([getPools(), activeId ? null : getPersonalOrgId()]);
  if (pools.length === 0) return null;
  const active = pools.find((p) => p.id === activeId);
  if (active) return active;
  const personalOrg = await getPersonalOrgId();
  return pools.find((p) => p.organization_id === personalOrg) ?? pools[0];
});
