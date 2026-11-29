import { cache } from "react";
import { createClient } from "../server";
import { DEPLETION_WINDOW_DAYS, type ConsumptionRow } from "@/lib/intelligence";

/** Use per product, for the stock forecast (Fase 15). Empty without migration 020: no forecast */
export const getConsumption = cache(async (): Promise<ConsumptionRow[]> => {
  const supabase = await createClient();
  const { data } = await supabase.rpc("product_consumption", { p_days: DEPLETION_WINDOW_DAYS });
  return data ?? [];
});
