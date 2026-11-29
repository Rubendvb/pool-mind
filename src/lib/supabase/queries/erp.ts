import { cache } from "react";
import { createClient } from "../server";
import type { AuditEntry, BudgetStatus, CompletedBudget, Contract, LooseCostRow, StockLot, VisitCostRow } from "@/lib/erp";

// Reads for the ERP (Fase 14, migration 019). RLS: stock for whoever sees the
// product; contracts, budgets, costs and audit for owners/admins only.

/** PostgREST returns at most 1000 rows per request: money must never be cut short */
const PAGE = 1000;

async function fetchAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>
): Promise<T[] | null> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) return null;
    rows.push(...(data ?? []));
    if ((data?.length ?? 0) < PAGE) return rows;
  }
}

// ─── Stock ───────────────────────────────────────────────────────────────────

const LOT_COLUMNS = "id, product_id, lot_code, expires_at, unit, initial_quantity, quantity, unit_cost, created_at";

/** Lots with stock of every product the user sees; null = migration 019 missing */
export const getOpenLots = cache(async (): Promise<StockLot[] | null> => {
  const supabase = await createClient();
  return fetchAll<StockLot>((from, to) =>
    supabase.from("inventory_lots").select(LOT_COLUMNS).gt("quantity", 0).order("id").range(from, to)
  );
});

/** Lots of a product, including the empty ones (newest first); null = error */
export const getProductLots = cache(async (productId: string): Promise<StockLot[] | null> => {
  const supabase = await createClient();
  return fetchAll<StockLot>((from, to) =>
    supabase
      .from("inventory_lots")
      .select(LOT_COLUMNS)
      .eq("product_id", productId)
      .order("created_at", { ascending: false })
      .order("id")
      .range(from, to)
  );
});

export interface StockMovement {
  id: string;
  lot_id: string;
  kind: "in" | "out" | "adjust";
  quantity: number;
  unit: string;
  reason: string | null;
  created_by: string | null;
  created_at: string;
}

export const getStockMovements = cache(async (productId: string, limit = 50): Promise<StockMovement[]> => {
  const supabase = await createClient();
  const { data } = await supabase
    .from("inventory_movements")
    .select("id, lot_id, kind, quantity, unit, reason, created_by, created_at")
    .eq("product_id", productId)
    .order("created_at", { ascending: false })
    .order("id")
    .limit(limit);
  return data ?? [];
});

// ─── Contracts, costs ──────────────────────────────────────────────────────────

const CONTRACT_COLUMNS = "id, client_id, description, monthly_price, starts_on, ends_on";

/** Company contracts (newest first); null = error/migration missing */
export const getContracts = cache(async (orgId: string): Promise<Contract[] | null> => {
  const supabase = await createClient();
  return fetchAll<Contract>((from, to) =>
    supabase
      .from("service_contracts")
      .select(CONTRACT_COLUMNS)
      .eq("organization_id", orgId)
      .order("starts_on", { ascending: false })
      .order("id")
      .range(from, to)
  );
});

export interface CostSettings {
  labor_cost_per_hour: number | null;
  visit_fixed_cost: number | null;
}

export const getCostSettings = cache(async (orgId: string): Promise<CostSettings> => {
  const supabase = await createClient();
  const { data } = await supabase
    .from("org_cost_settings")
    .select("labor_cost_per_hour, visit_fixed_cost")
    .eq("organization_id", orgId)
    .maybeSingle();
  return data ?? { labor_cost_per_hour: null, visit_fixed_cost: null };
});

/** Finished visits (by check-out) with their costs; null = error */
export const getVisitCosts = cache(async (orgId: string, from: string, to: string): Promise<VisitCostRow[] | null> => {
  const supabase = await createClient();
  return fetchAll<VisitCostRow>((a, b) =>
    supabase.rpc("org_visit_costs", { p_org_id: orgId, p_from: from, p_to: to }).range(a, b)
  );
});

export const getVisitCost = cache(async (orgId: string, visitId: string): Promise<VisitCostRow | null> => {
  const supabase = await createClient();
  const { data } = await supabase.rpc("org_visit_costs", {
    p_org_id: orgId,
    p_from: null,
    p_to: null,
    p_visit_id: visitId,
  });
  return data?.[0] ?? null;
});

/** Company applications outside any finished visit, by client; null = error */
export const getLooseCosts = cache(async (orgId: string, from: string, to: string): Promise<LooseCostRow[] | null> => {
  const supabase = await createClient();
  return fetchAll<LooseCostRow>((a, b) =>
    supabase.rpc("org_loose_applications", { p_org_id: orgId, p_from: from, p_to: to }).range(a, b)
  );
});

export const getAuditLog = cache(async (orgId: string, limit = 30): Promise<AuditEntry[]> => {
  const supabase = await createClient();
  const { data } = await supabase
    .from("audit_log")
    .select("id, actor_id, table_name, row_id, action, diff, at")
    .eq("organization_id", orgId)
    .order("at", { ascending: false })
    .limit(limit);
  return data ?? [];
});

// ─── Budgets ───────────────────────────────────────────────────────────────────

export interface Budget {
  id: string;
  organization_id: string;
  client_id: string;
  number: number;
  title: string;
  status: BudgetStatus;
  valid_until: string | null;
  notes: string | null;
  discount: number;
  total: number;
  sent_at: string | null;
  decided_at: string | null;
  completed_at: string | null;
  created_at: string;
}

const BUDGET_COLUMNS =
  "id, organization_id, client_id, number, title, status, valid_until, notes, discount, total, sent_at, decided_at, completed_at, created_at";

/** Company budgets (newest first); null = error/migration missing */
export const getBudgets = cache(async (orgId: string): Promise<Budget[] | null> => {
  const supabase = await createClient();
  return fetchAll<Budget>((from, to) =>
    supabase
      .from("budgets")
      .select(BUDGET_COLUMNS)
      .eq("organization_id", orgId)
      .order("number", { ascending: false })
      .range(from, to)
  );
});

/** Budgets whose service was finished in [from, to): the revenue of the period */
export const getCompletedBudgets = cache(
  async (orgId: string, from: string, to: string): Promise<CompletedBudget[] | null> => {
    const supabase = await createClient();
    return fetchAll<CompletedBudget>((a, b) =>
      supabase
        .from("budgets")
        .select("client_id, total")
        .eq("organization_id", orgId)
        .eq("status", "done")
        .gte("completed_at", from)
        .lt("completed_at", to)
        .order("id")
        .range(a, b)
    );
  }
);

export interface BudgetItem {
  id: string;
  position: number;
  kind: "service" | "product";
  description: string;
  quantity: number;
  unit_price: number;
  line_total: number;
}

export const getBudget = cache(async (id: string): Promise<(Budget & { items: BudgetItem[] }) | null> => {
  const supabase = await createClient();
  const [{ data: budget }, { data: items, error }] = await Promise.all([
    supabase.from("budgets").select(BUDGET_COLUMNS).eq("id", id).maybeSingle(),
    supabase
      .from("budget_items")
      .select("id, position, kind, description, quantity, unit_price, line_total")
      .eq("budget_id", id)
      .order("position"),
  ]);
  if (!budget || error) return null;
  return { ...budget, items: items ?? [] };
});
