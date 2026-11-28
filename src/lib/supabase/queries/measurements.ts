import { cache } from "react";
import { createClient } from "../server";

export const getMeasurements = cache(async (poolId: string, limit = 10) => {
  const supabase = await createClient();
  const { data } = await supabase
    .from("measurements")
    .select("*")
    .eq("pool_id", poolId)
    .is("deleted_at", null)
    .order("measured_at", { ascending: false })
    .limit(limit);
  return data ?? [];
});
