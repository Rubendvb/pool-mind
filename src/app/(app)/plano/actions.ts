"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { applyProduct } from "@/lib/supabase/applications";
import { requirePoolAccess } from "@/lib/supabase/access";
import { fetchCarryOverSteps } from "@/lib/supabase/queries/treatment";
import { calcDosages, ENGINE_VERSION, RANGES_VERSION } from "@/lib/chemistry";
import { productsForPool } from "@/lib/erp";
import { buildPlanSteps, canApply, isPlanFinished, stepStates } from "@/lib/treatment/plan";
import { idSchema, parse } from "@/lib/validation/common";
import { completeStepSchema } from "@/lib/validation/schemas";
import { log } from "@/lib/logger";
import type { Json } from "@/lib/supabase/types";
import type { Measurement, PoolType, Product, ProductDosageRule, TreatmentStep } from "@/types";
import { dbErrorMessage } from "@/lib/supabase/errors";

const UNIQUE_VIOLATION = "23505";

function revalidatePlanViews() {
  revalidatePath("/plano");
  revalidatePath("/");
}

/**
 * Creates a plan from the pool's latest measurement. Doses are recomputed here from
 * the stored measurement, products and rules — never taken from the client.
 */
export async function createTreatmentPlan(poolId: string) {
  const id = parse(idSchema, poolId);
  if (!id.ok) return { error: id.error };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Não autenticado" };

  const access = await requirePoolAccess(supabase, id.data, "write");
  if (!access.ok) return { error: access.error };

  // Company pool: the company's products (staff only, by RLS); otherwise the caller's own
  const { data: pool } = await supabase.from("pools").select("id, volume, type, organization_id").eq("id", id.data).maybeSingle();
  if (!pool) return { error: "Piscina não encontrada" };
  if (!(pool.volume > 0)) return { error: "Configure o volume da piscina antes de gerar o plano." };

  const [{ data: measurement }, { data: products }, { data: rules }] = await Promise.all([
    supabase
      .from("measurements")
      .select("*")
      .eq("pool_id", pool.id)
      .is("deleted_at", null)
      .order("measured_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase.from("products").select("*").is("deleted_at", null).order("name", { ascending: true }),
    supabase.from("product_dosage_rules").select("*").eq("is_active", true),
  ]);
  if (!measurement) return { error: "Registre uma medição antes de gerar o plano." };

  const recs = calcDosages(
    measurement as Measurement,
    pool.volume,
    productsForPool((products ?? []) as Product[], pool.organization_id),
    (rules ?? []) as ProductDosageRule[],
    { poolType: pool.type as PoolType }
  );
  const steps = buildPlanSteps(recs);
  if (steps.length === 0) return { error: "Nenhuma correção necessária para a última medição." };

  const { data: plan, error: planError } = await supabase
    .from("treatment_plans")
    .insert({
      user_id: user.id,
      pool_id: pool.id,
      measurement_id: measurement.id,
      engine_version: ENGINE_VERSION,
      ranges_version: RANGES_VERSION,
    })
    .select("id")
    .single();

  if (planError || !plan) {
    if (planError?.code === UNIQUE_VIOLATION) {
      return { error: "Já existe um plano ativo para esta piscina." };
    }
    log({ level: "error", action: "createTreatmentPlan", userId: user.id, poolId, error: planError?.message });
    return { error: dbErrorMessage(planError, "Erro ao criar o plano") };
  }

  const { error: stepsError } = await supabase.from("treatment_steps").insert(
    steps.map((s) => ({
      plan_id: plan.id,
      position: s.position,
      effect: s.effect,
      action: s.action,
      product_name: s.product_name,
      product_id: s.product_id,
      amount: s.amount,
      unit: s.unit,
      blocked_reason: s.blocked_reason,
      note: s.note,
      wait_minutes: s.wait_minutes,
      requires_retest: s.requires_retest,
      recommendation: s.recommendation as unknown as Json,
    }))
  );

  if (stepsError) {
    // No DELETE policy (plans are history): cancel the empty plan instead
    await supabase
      .from("treatment_plans")
      .update({ status: "cancelled", finished_at: new Date().toISOString() })
      .eq("id", plan.id);
    log({ level: "error", action: "createTreatmentPlan.steps", userId: user.id, poolId, error: stepsError.message });
    return { error: dbErrorMessage(stepsError) };
  }

  revalidatePlanViews();
  return { id: plan.id };
}

export async function cancelTreatmentPlan(planId: string) {
  const id = parse(idSchema, planId);
  if (!id.ok) return { error: id.error };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Não autenticado" };

  const { data: plan } = await supabase.from("treatment_plans").select("pool_id").eq("id", id.data).maybeSingle();
  if (!plan) return { error: "Plano não encontrado" };
  const access = await requirePoolAccess(supabase, plan.pool_id, "write");
  if (!access.ok) return { error: access.error };

  const { error } = await supabase
    .from("treatment_plans")
    .update({ status: "cancelled", finished_at: new Date().toISOString() })
    .eq("id", id.data)
    .eq("status", "active");

  if (error) return { error: dbErrorMessage(error) };
  revalidatePlanViews();
}

/**
 * Finishes a step: apply (stock debit), done (applied without stock control) or skip.
 * The release rule is checked here with the server clock.
 */
export async function completePlanStep(input: {
  stepId: string;
  mode: "apply" | "done" | "skip";
  quantity?: number | null;
  notes?: string | null;
}) {
  const parsed = parse(completeStepSchema, input);
  if (!parsed.ok) return { error: parsed.error };
  const { stepId, mode, quantity, notes } = parsed.data;

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Não autenticado" };

  const { data: stepRow } = await supabase.from("treatment_steps").select("plan_id").eq("id", stepId).maybeSingle();
  if (!stepRow) return { error: "Etapa não encontrada" };

  const { data: plan } = await supabase
    .from("treatment_plans")
    .select("id, pool_id, measurement_id, status")
    .eq("id", stepRow.plan_id)
    .maybeSingle();
  if (!plan) return { error: "Plano não encontrado" };
  if (plan.status !== "active") return { error: "Este plano já foi encerrado." };
  const access = await requirePoolAccess(supabase, plan.pool_id, "write");
  if (!access.ok) return { error: access.error };

  const [{ data: stepsData }, { data: last }] = await Promise.all([
    supabase.from("treatment_steps").select("*").eq("plan_id", plan.id).order("position"),
    supabase
      .from("measurements")
      .select("measured_at")
      .eq("pool_id", plan.pool_id)
      .is("deleted_at", null)
      .order("measured_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  const steps = (stepsData ?? []) as unknown as TreatmentStep[];
  const step = steps.find((s) => s.id === stepId);
  if (!step) return { error: "Etapa não encontrada" };

  const now = new Date();
  const carryOver = await fetchCarryOverSteps(supabase, plan.pool_id, now);
  const state = stepStates(steps, now, last?.measured_at ?? null, carryOver).get(step.id);

  // Only the current step can be finished; skipping doesn't need to wait for its release
  switch (state?.kind) {
    case "ready":
      break;
    case "waiting":
      if (mode !== "skip") return { error: "Esta etapa ainda não foi liberada: respeite o intervalo." };
      break;
    case "needs_retest":
      if (mode !== "skip") return { error: "Meça a água de novo antes desta etapa." };
      break;
    case "needs_update":
      if (mode !== "skip") return { error: "A dose desta etapa foi estimada: atualize o plano com a nova medição." };
      break;
    case "locked":
      return { error: "Conclua as etapas anteriores primeiro." };
    default:
      return { error: "Etapa já concluída." };
  }

  let applicationId: string | null = null;
  if (mode === "apply") {
    if (!canApply(step) || !step.product_id) {
      return { error: "Esta etapa não tem um produto com dose calculada para debitar do estoque." };
    }
    // Shared pools: a plan made by another member points at THEIR stock (RLS hides it).
    // Company stock is visible to the whole team
    const { data: ownProduct } = await supabase.from("products").select("id").eq("id", step.product_id).maybeSingle();
    if (!ownProduct) {
      return {
        error: "O produto desta etapa é do estoque de quem criou o plano. Use \"Feito\" para registrar sem debitar o seu estoque.",
      };
    }
    // Step id as idempotency key: a retry after a failure below never debits twice
    const result = await applyProduct(supabase, {
      productId: step.product_id,
      quantityUsed: quantity!,
      unit: step.unit,
      measurementId: plan.measurement_id,
      notes,
      idempotencyKey: step.id,
    });
    if ("error" in result) {
      log({ level: "error", action: "completePlanStep.apply", userId: user.id, stepId, error: result.error });
      return { error: result.error };
    }
    applicationId = result.id;
  }

  const { data: updated, error } = await supabase
    .from("treatment_steps")
    .update({
      status: mode === "skip" ? "skipped" : "done",
      finished_at: now.toISOString(),
      applied_amount: mode === "skip" ? null : quantity,
      applied_unit: mode === "skip" || quantity === null ? null : step.unit,
      application_id: applicationId,
    })
    .eq("id", step.id)
    .eq("status", "pending")
    .select("id");

  if (error || !updated?.length) {
    log({ level: "error", action: "completePlanStep.update", userId: user.id, stepId, error: error?.message });
    return {
      error: applicationId
        ? "A aplicação foi registrada, mas a etapa não foi concluída. Tente de novo (o estoque não será debitado duas vezes)."
        : error?.message ?? "Etapa já concluída.",
    };
  }

  const after = steps.map((s) => (s.id === step.id ? { ...s, status: mode === "skip" ? "skipped" : "done" } : s));
  if (isPlanFinished(after as TreatmentStep[])) {
    await supabase
      .from("treatment_plans")
      .update({ status: "completed", finished_at: now.toISOString() })
      .eq("id", plan.id)
      .eq("status", "active");
  }

  revalidatePlanViews();
  if (applicationId) {
    revalidatePath("/produtos", "layout");
    revalidatePath("/pro", "layout");
    revalidatePath("/insights");
  }
}

/** Replaces the active plan with a new one built from the latest measurement */
export async function regenerateTreatmentPlan(planId: string) {
  const id = parse(idSchema, planId);
  if (!id.ok) return { error: id.error };

  const supabase = await createClient();
  const { data: plan } = await supabase
    .from("treatment_plans")
    .select("pool_id")
    .eq("id", id.data)
    .eq("status", "active")
    .maybeSingle();
  if (!plan) return { error: "Plano não encontrado ou já encerrado." };

  const cancelled = await cancelTreatmentPlan(id.data);
  if (cancelled?.error) return cancelled;
  return createTreatmentPlan(plan.pool_id);
}
