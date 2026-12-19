"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { ADMIN_ROLES, requireOrgRole } from "@/lib/supabase/access";
import { idSchema, optionalIdSchema, parse } from "@/lib/validation/common";
import { budgetSchema, budgetStatusSchema } from "@/lib/validation/schemas";
import { log } from "@/lib/logger";
import type { Json } from "@/lib/supabase/types";
import { dbErrorMessage } from "@/lib/supabase/errors";

// Budgets: owners/admins only. save_budget computes the total and replaces the
// items in one transaction; set_budget_status owns the transitions (migration 019).

type Supabase = Awaited<ReturnType<typeof createClient>>;

async function requireBudgetAdmin(supabase: Supabase, budgetId: string) {
  const { data } = await supabase.from("budgets").select("organization_id").eq("id", budgetId).maybeSingle();
  if (!data) return { ok: false as const, error: "Orçamento não encontrado" };
  return requireOrgRole(supabase, data.organization_id, ADMIN_ROLES);
}

function dbError(action: string, userId: string, error: { code?: string; message: string } | null, fallback?: string) {
  log({ level: "error", action, userId, error: error?.message ?? null });
  if (error?.code === "PGRST202") return { error: "Recurso indisponível: aplique a migration 019_erp.sql." };
  return { error: dbErrorMessage(error, fallback) };
}

/** Creates (budgetId null) or rewrites a draft. The client is fixed after creation */
export async function saveBudget(
  budgetId: string | null,
  clientId: string,
  input: unknown
): Promise<{ id: string } | { error: string }> {
  const id = parse(optionalIdSchema, budgetId);
  if (!id.ok) return { error: id.error };
  const client = parse(idSchema, clientId);
  if (!client.ok) return { error: "Escolha o cliente" };
  const budget = parse(budgetSchema, input);
  if (!budget.ok) return { error: budget.error };

  const supabase = await createClient();
  const { data: row } = await supabase.from("clients").select("organization_id").eq("id", client.data).maybeSingle();
  if (!row) return { error: "Cliente não encontrado" };
  const access = await requireOrgRole(supabase, row.organization_id, ADMIN_ROLES);
  if (!access.ok) return { error: access.error };

  const { data, error } = await supabase.rpc("save_budget", {
    p_budget_id: id.data,
    p_client_id: client.data,
    p_title: budget.data.title,
    p_valid_until: budget.data.valid_until,
    p_notes: budget.data.notes,
    p_discount: budget.data.discount,
    p_items: budget.data.items as unknown as Json,
  });
  if (error || !data) return dbError("saveBudget", access.userId, error, "Não foi possível salvar o orçamento");
  revalidatePath("/pro", "layout");
  return { id: data };
}

export async function setBudgetStatus(budgetId: string, status: string) {
  const id = parse(idSchema, budgetId);
  if (!id.ok) return { error: id.error };
  const next = parse(budgetStatusSchema, status);
  if (!next.ok) return { error: next.error };

  const supabase = await createClient();
  const access = await requireBudgetAdmin(supabase, id.data);
  if (!access.ok) return { error: access.error };

  const { error } = await supabase.rpc("set_budget_status", { p_budget_id: id.data, p_status: next.data });
  if (error) return dbError("setBudgetStatus", access.userId, error);
  revalidatePath("/pro", "layout");
}

export async function deleteBudget(budgetId: string) {
  const id = parse(idSchema, budgetId);
  if (!id.ok) return { error: id.error };

  const supabase = await createClient();
  const access = await requireBudgetAdmin(supabase, id.data);
  if (!access.ok) return { error: access.error };

  const { data, error } = await supabase.from("budgets").delete().eq("id", id.data).select("id");
  if (error) return dbError("deleteBudget", access.userId, error);
  if (!data?.length) return { error: "Só rascunhos podem ser excluídos" };
  revalidatePath("/pro", "layout");
}
