import { cache } from "react";
import { createClient } from "../server";

// cache() deduplica chamadas idênticas dentro do mesmo request —
// getPool() pode ser chamado em vários Server Components sem custo extra.
export const getPool = cache(async () => {
  const supabase = await createClient();
  const { data } = await supabase
    .from("pools")
    .select("*")
    .order("created_at", { ascending: true })
    .limit(1)
    .single();
  return data;
});
