import { cache } from "react";
import { cookies } from "next/headers";
import { createClient } from "../server";
import { getPersonalOrgId } from "./fieldService";

/** Cookie holding the pool the user is currently looking at */
export const ACTIVE_POOL_COOKIE = "active_pool_id";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Pool id saved in the cookie, not validated against the user's pools: getPool() checks it */
export const getActivePoolHint = cache(async (): Promise<string | null> => {
  const value = (await cookies()).get(ACTIVE_POOL_COOKIE)?.value;
  return value && UUID.test(value) ? value : null;
});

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
  const activeId = await getActivePoolHint();
  // Without a cookie the personal organization is needed too: ask for both at once
  const [pools] = await Promise.all([getPools(), activeId ? null : getPersonalOrgId()]);
  if (pools.length === 0) return null;
  const active = pools.find((p) => p.id === activeId);
  if (active) return active;
  const personalOrg = await getPersonalOrgId();
  return pools.find((p) => p.organization_id === personalOrg) ?? pools[0];
});

/**
 * Runs `load` for the active pool without waiting for getPool(): it starts at
 * once with the id saved in the cookie and is used only when getPool() confirms
 * that pool (otherwise it runs again with the right one). Saves one round trip
 * to the database on every pool page. `load` must use cache()d reads, so the
 * components that call them again reuse the same requests. The early reads go
 * through RLS like any other: a stale cookie only wastes them.
 */
export async function forActivePool<T>(load: (poolId: string) => Promise<T>): Promise<T | null> {
  const hint = await getActivePoolHint();
  const early = hint ? load(hint) : null;
  // Awaited below when the pool matches; otherwise discarded without an unhandled rejection
  early?.catch(() => {});
  const pool = await getPool();
  if (!pool) return null;
  return early && pool.id === hint ? early : load(pool.id);
}

/** forActivePool for reads that components below the page await on their own */
export function preloadActivePool(load: (poolId: string) => Promise<unknown>): void {
  forActivePool(load).catch(() => {});
}
