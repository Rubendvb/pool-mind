import { cache } from "react";
import { createClient } from "../server";
import type { CyaApplication } from "@/lib/chemistry/cya";
import { CARRY_OVER_WINDOW_MIN, type CarryOverStep } from "@/lib/treatment/plan";
import type { TreatmentPlan, TreatmentPlanWithSteps, TreatmentStep } from "@/types";

// Every read here returns null/[] when the query fails (e.g. migration 014 not
// applied yet), so the dashboard keeps rendering.

async function withSteps(plan: TreatmentPlan): Promise<TreatmentPlanWithSteps> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("treatment_steps")
    .select("*")
    .eq("plan_id", plan.id)
    .order("position", { ascending: true });
  return { ...plan, steps: (data ?? []) as unknown as TreatmentStep[] };
}

/** The active plan of a pool, with its steps */
export const getActivePlan = cache(async (poolId: string): Promise<TreatmentPlanWithSteps | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("treatment_plans")
    .select("*")
    .eq("pool_id", poolId)
    .eq("status", "active")
    .maybeSingle();
  if (error || !data) return null;
  return withSteps(data as TreatmentPlan);
});

/** A plan by id (RLS restricts it to the user's own plans) */
export const getPlan = cache(async (planId: string): Promise<TreatmentPlanWithSteps | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase.from("treatment_plans").select("*").eq("id", planId).maybeSingle();
  if (error || !data) return null;
  return withSteps(data as TreatmentPlan);
});

/** Finished plans of a pool, newest first */
export const getPlanHistory = cache(async (poolId: string, limit = 5): Promise<TreatmentPlan[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("treatment_plans")
    .select("*")
    .eq("pool_id", poolId)
    .neq("status", "active")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) return [];
  return (data ?? []) as TreatmentPlan[];
});

type Client = Awaited<ReturnType<typeof createClient>>;

/**
 * Steps done in the pool's finished/cancelled plans within the acid ↔ chlorine window.
 * Used by both the page and the Server Action (not cached: takes the action's client).
 */
export async function fetchCarryOverSteps(supabase: Client, poolId: string, now: Date): Promise<CarryOverStep[]> {
  const since = new Date(now.getTime() - CARRY_OVER_WINDOW_MIN * 60_000).toISOString();
  const { data: plans, error } = await supabase
    .from("treatment_plans")
    .select("id")
    .eq("pool_id", poolId)
    .neq("status", "active")
    .gte("finished_at", since);
  if (error || !plans?.length) return [];

  const { data: steps } = await supabase
    .from("treatment_steps")
    .select("effect, finished_at")
    .in("plan_id", plans.map((p) => p.id))
    .eq("status", "done")
    .gte("finished_at", since);
  return (steps ?? [])
    .filter((s): s is { effect: string | null; finished_at: string } => s.finished_at !== null)
    .map((s) => ({ effect: s.effect, finished_at: s.finished_at }));
}

export const getCarryOverSteps = cache(async (poolId: string, nowIso: string) =>
  fetchCarryOverSteps(await createClient(), poolId, new Date(nowIso))
);

/** How far back to look for applications when CYA was never measured */
const CYA_LOOKBACK_DAYS = 180;

/**
 * Applications attributed to a pool after `since` (for the CYA estimate), from
 * every member of the pool. product_applications has no pool_id: an application
 * belongs to the pool of the measurement it was made from. Applications without a
 * measurement are ignored. Uses pool_cya_applications() (migration 017), which
 * returns only the fields the estimate needs; falls back to the caller's own
 * applications when the function isn't there yet.
 */
export const getCyaApplications = cache(
  async (poolId: string, since: string | null): Promise<CyaApplication[]> => {
    const supabase = await createClient();
    const from = since ?? new Date(Date.now() - CYA_LOOKBACK_DAYS * 86_400_000).toISOString();

    const shared = await supabase.rpc("pool_cya_applications", { p_pool_id: poolId, p_since: from });
    if (!shared.error) {
      return (shared.data ?? []).map((a) => ({
        quantity_used: Number(a.quantity_used),
        unit: a.unit,
        applied_at: a.applied_at,
        catalog_key: a.catalog_key,
        concentration: a.concentration === null ? null : Number(a.concentration),
      }));
    }

    const { data: apps, error } = await supabase
      .from("product_applications")
      .select("product_id, measurement_id, quantity_used, unit, applied_at")
      .gt("applied_at", from)
      .not("measurement_id", "is", null)
      .not("product_id", "is", null);
    if (error || !apps?.length) return [];

    const measurementIds = [...new Set(apps.map((a) => a.measurement_id!))];
    const productIds = [...new Set(apps.map((a) => a.product_id!))];

    // Soft-deleted measurements and products still count: the chemicals went into the water
    const [{ data: ms }, { data: products }] = await Promise.all([
      supabase.from("measurements").select("id").eq("pool_id", poolId).in("id", measurementIds),
      supabase.from("products").select("id, catalog_key, concentration").in("id", productIds),
    ]);

    const poolMeasurements = new Set((ms ?? []).map((m) => m.id));
    const byId = new Map((products ?? []).map((p) => [p.id, p]));

    return apps
      .filter((a) => poolMeasurements.has(a.measurement_id!))
      .map((a) => {
        const p = byId.get(a.product_id!);
        return {
          quantity_used: Number(a.quantity_used),
          unit: a.unit,
          applied_at: a.applied_at,
          catalog_key: p?.catalog_key ?? null,
          concentration: p?.concentration ?? null,
        };
      });
  }
);

/** Latest measurement of the pool that has CYA */
export const getLastCyaMeasurement = cache(
  async (poolId: string): Promise<{ value: number; measured_at: string } | null> => {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("measurements")
      .select("cya, measured_at")
      .eq("pool_id", poolId)
      .is("deleted_at", null)
      .not("cya", "is", null)
      .order("measured_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error || !data || data.cya === null) return null;
    return { value: data.cya, measured_at: data.measured_at };
  }
);

/**
 * Inputs of the CYA estimate in one round trip: the last CYA reading and the
 * applications of the default window (CYA_LOOKBACK_DAYS) load together, instead of
 * waiting for the reading to know where to start. estimateCya() already ignores
 * applications up to the reading, so the wider list gives the same result. Only
 * a reading older than the window needs a second request.
 */
export const getCyaInputs = cache(async (poolId: string) => {
  const [lastCya, recent] = await Promise.all([getLastCyaMeasurement(poolId), getCyaApplications(poolId, null)]);
  // Taken after the window's start was computed: a reading at or after it is covered
  const windowStart = Date.now() - CYA_LOOKBACK_DAYS * 86_400_000;
  const applications =
    lastCya && new Date(lastCya.measured_at).getTime() < windowStart
      ? await getCyaApplications(poolId, lastCya.measured_at)
      : recent;
  return { lastCya, applications };
});
