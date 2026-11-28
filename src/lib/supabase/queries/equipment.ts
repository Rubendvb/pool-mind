import { cache } from "react";
import { createClient } from "../server";
import type { FilterPressureLog, MaintenanceLog, PoolEquipment, PumpRuntimeLog } from "@/types";
import { shiftDate } from "@/lib/equipment/runtime";
import { getTodayBrazil } from "@/lib/utils/date";

// Every read returns [] when the query fails (e.g. migration 016 not applied
// yet), so the pool pages keep rendering. Callers pass a pool id they already
// validated against getPools(); RLS restricts rows to the user's own.

/** Equipment of a pool, oldest first */
export const getEquipment = cache(async (poolId: string): Promise<PoolEquipment[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("pool_equipment")
    .select("*")
    .eq("pool_id", poolId)
    .order("created_at", { ascending: true });
  if (error) return [];
  return (data ?? []) as PoolEquipment[];
});

export interface EquipmentLogs {
  pressure: FilterPressureLog[];
  maintenance: MaintenanceLog[];
  /** Last RUNTIME_RECENT_DAYS days only (list + average) */
  runtime: PumpRuntimeLog[];
  /** Sum of ALL runtime logs per equipment id (view pump_runtime_totals); null if the view failed */
  runtimeTotals: Record<string, number> | null;
}

const RUNTIME_RECENT_DAYS = 14;

/**
 * Logs of the given equipment, newest first. Pressure and maintenance are
 * capped; runtime rows are only the recent ones — the accumulated hours come
 * summed from the database, so they are never truncated by the API row limit.
 */
export const getEquipmentLogs = cache(async (equipmentIds: string[]): Promise<EquipmentLogs> => {
  if (equipmentIds.length === 0) return { pressure: [], maintenance: [], runtime: [], runtimeTotals: {} };
  const supabase = await createClient();
  const since = shiftDate(getTodayBrazil(), -(RUNTIME_RECENT_DAYS - 1));
  const [pressure, maintenance, runtime, totals] = await Promise.all([
    supabase
      .from("filter_pressure_logs")
      .select("id, equipment_id, pressure_kgf, measured_at, notes")
      .in("equipment_id", equipmentIds)
      .order("measured_at", { ascending: false })
      .limit(200),
    supabase
      .from("equipment_maintenance_logs")
      .select("id, equipment_id, kind, performed_at, notes")
      .in("equipment_id", equipmentIds)
      .order("performed_at", { ascending: false })
      .limit(200),
    supabase
      .from("pump_runtime_logs")
      .select("id, equipment_id, run_date, hours, notes")
      .in("equipment_id", equipmentIds)
      .gte("run_date", since)
      .order("run_date", { ascending: false }),
    supabase.from("pump_runtime_totals").select("equipment_id, logged_hours").in("equipment_id", equipmentIds),
  ]);
  return {
    pressure: (pressure.data ?? []) as FilterPressureLog[],
    maintenance: (maintenance.data ?? []) as MaintenanceLog[],
    runtime: (runtime.data ?? []) as PumpRuntimeLog[],
    runtimeTotals: totals.error
      ? null
      : Object.fromEntries((totals.data ?? []).map((t) => [t.equipment_id, Number(t.logged_hours)])),
  };
});
