import { cache } from "react";
import { createClient } from "../server";
import { getTodayBrazil } from "@/lib/utils/date";
import type { Task } from "@/types";

/**
 * Tasks of the pool plus the caller's personal tasks (no pool), soonest first.
 * RLS decides what is visible: a pool task for every member of the pool, a
 * personal one only for its creator (migration 021).
 */
export const getTasks = cache(async (poolId: string | null): Promise<Task[]> => {
  const supabase = await createClient();
  const today = getTodayBrazil();

  const query = supabase.from("tasks").select("*").order("next_due", { ascending: true });
  let { data, error } = await (poolId
    ? query.or(`pool_id.eq.${poolId},pool_id.is.null`)
    : query.is("pool_id", null));
  // Migration 021 not applied yet (no pool_id column): the old list, all the user's tasks
  if (error?.code === "42703") {
    ({ data, error } = await supabase.from("tasks").select("*").order("next_due", { ascending: true }));
    data = (data ?? []).map((t) => ({ ...t, pool_id: null }));
  }

  return (data ?? []).map((t) => ({
    ...t,
    status:
      t.status === "pendente" && t.next_due < today
        ? ("atrasada" as const)
        : t.status,
  }));
});
