import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  addMonths,
  BUDGET_STATUSES,
  BUDGET_TRANSITIONS,
  budgetSubtotal,
  contractRevenue,
  daysInMonth,
  describeAudit,
  expiryAlerts,
  expiryStatus,
  isBudgetExpired,
  isLowStock,
  isMonth,
  lineTotal,
  monthRange,
  productsForPool,
  sortLotsForUse,
  stockValue,
  summarizeMonth,
  visitCost,
  whatsappBudgetText,
  type VisitCostRow,
} from "@/lib/erp";
import { parse, parseForm } from "@/lib/validation/common";
import {
  budgetSchema,
  contractSchema,
  costSettingsSchema,
  PRODUCT_UPDATABLE_COLUMNS,
  productSchema,
  productUpdateSchema,
  stockEntrySchema,
  visitFinancialsSchema,
} from "@/lib/validation/schemas";
import type { Product } from "@/types";

const MIGRATION = readFileSync(join(process.cwd(), "supabase/migrations/019_erp.sql"), "utf8");

const product = (p: Partial<Product>): Product =>
  ({
    id: "p", user_id: "u", name: "Cloro", category: "chlorine", unit: "kg", quantity: 1, is_active: true,
    price: null, price_unit: null, package_quantity: null, expiration_date: null, organization_id: null, ...p,
  }) as Product;

function form(entries: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(entries)) fd.set(k, v);
  return fd;
}

describe("stock", () => {
  it("uses the configured minimum, including 0, then the default", () => {
    expect(isLowStock(product({ quantity: 1 }))).toBe(true);
    expect(isLowStock(product({ quantity: 1.1 }))).toBe(false);
    expect(isLowStock(product({ unit: "g", quantity: 500 }))).toBe(true);
    expect(isLowStock(product({ quantity: 4, min_quantity: 5 }))).toBe(true);
    expect(isLowStock(product({ quantity: 0.5, min_quantity: 0 }))).toBe(false);
    expect(isLowStock(product({ quantity: null, min_quantity: 5 }))).toBe(false);
  });

  it("classifies expiry; the last day is still valid", () => {
    const today = "2026-11-28";
    expect(expiryStatus(null, today)).toBe("none");
    expect(expiryStatus("2026-11-27", today)).toBe("expired");
    expect(expiryStatus("2026-11-28", today)).toBe("soon");
    expect(expiryStatus("2026-12-28", today)).toBe("soon");
    expect(expiryStatus("2026-12-29", today)).toBe("ok");
  });

  it("orders lots like the database: soonest valid first, no expiry, expired last", () => {
    const lot = (id: string, expires_at: string | null) => ({ id, expires_at, created_at: "2026-01-01" });
    const sorted = sortLotsForUse(
      [lot("expired", "2020-01-01"), lot("none", null), lot("late", "2099-01-01"), lot("soon", "2027-01-01")],
      "2026-11-28"
    );
    expect(sorted.map((l) => l.id)).toEqual(["soon", "late", "none", "expired"]);
  });

  it("alerts look at each lot, or at the product date when untracked", () => {
    const { expired, soon } = expiryAlerts(
      [
        product({ id: "lots", expiration_date: "2099-01-01" }),
        product({ id: "untracked", quantity: null, expiration_date: "2026-12-01" }),
        product({ id: "empty", quantity: 0, expiration_date: "2020-01-01" }),
      ],
      [
        { product_id: "lots", quantity: 1, expires_at: "2020-01-01" },
        { product_id: "lots", quantity: 1, expires_at: "2099-01-01" },
        { product_id: "empty", quantity: 0, expires_at: "2020-01-01" },
      ],
      "2026-11-28"
    );
    expect([...expired]).toEqual(["lots"]);
    expect([...soon]).toEqual(["untracked"]);
  });

  it("values lots by their cost, then by the product price; unknown → null", () => {
    const lots = [
      { quantity: 2, unit_cost: 12.5, unit: "kg" },
      { quantity: 1, unit_cost: null, unit: "kg" },
    ];
    expect(stockValue(product({ price: 100, price_unit: "kg", package_quantity: 10 }), lots)).toBe(35);
    expect(stockValue(product({}), lots)).toBeNull();
  });

  describe("productsForPool", () => {
    const own = product({ id: "own" });
    const mine = product({ id: "a", organization_id: "orgA" });
    const other = product({ id: "b", organization_id: "orgB" });

    it("never offers company stock outside that company's pools", () => {
      expect(productsForPool([own, mine, other], null)).toEqual([own]);
      expect(productsForPool([own, mine, other], "personal-org")).toEqual([own]);
    });
    it("uses only the company's stock in its pools", () => {
      expect(productsForPool([own, mine, other], "orgA")).toEqual([mine]);
    });
    it("falls back to the person's own while the company has no active product", () => {
      expect(productsForPool([own, { ...mine, is_active: false }], "orgA")).toEqual([own]);
    });
  });
});

describe("budgets", () => {
  it("rounds each line like numeric in the database", () => {
    expect(lineTotal({ quantity: 1.5, unit_price: 100.33 })).toBe(150.5);
    expect(lineTotal({ quantity: 1, unit_price: 1.005 })).toBe(1.01);
    expect(lineTotal({ quantity: 0.333, unit_price: 10 })).toBe(3.33);
    expect(budgetSubtotal([{ quantity: 3, unit_price: 0.1 }, { quantity: 1, unit_price: 0.2 }])).toBe(0.5);
  });

  it("has the same transitions as set_budget_status", () => {
    for (const from of BUDGET_STATUSES) {
      const rule = MIGRATION.match(new RegExp(`WHEN '${from}'\\s+THEN p_status (?:=|IN) (.+)`))?.[1] ?? "";
      const allowed = [...rule.matchAll(/'(\w+)'/g)].map((m) => m[1]);
      expect(allowed.sort(), from).toEqual([...BUDGET_TRANSITIONS[from]].sort());
    }
  });

  it("expires the day after the validity, only while open", () => {
    expect(isBudgetExpired({ status: "sent", valid_until: "2026-11-28" }, "2026-11-28")).toBe(false);
    expect(isBudgetExpired({ status: "sent", valid_until: "2026-11-27" }, "2026-11-28")).toBe(true);
    expect(isBudgetExpired({ status: "approved", valid_until: "2026-11-27" }, "2026-11-28")).toBe(false);
    expect(isBudgetExpired({ status: "sent", valid_until: null }, "2026-11-28")).toBe(false);
  });

  it("validates items and discount", () => {
    const item = { kind: "service", description: "Limpeza", quantity: "1,5", unit_price: "100" };
    const ok = parse(budgetSchema, { title: "T", valid_until: "", notes: "", discount: "", items: [item] });
    expect(ok).toMatchObject({ ok: true, data: { discount: 0, valid_until: null, items: [{ quantity: 1.5, unit_price: 100 }] } });
    expect(parse(budgetSchema, { title: "T", discount: "150,01", items: [item] })).toEqual({
      ok: false,
      error: "O desconto não pode ser maior que o total dos itens",
    });
    expect(parse(budgetSchema, { title: "T", items: [] })).toEqual({ ok: false, error: "Adicione pelo menos um item" });
    expect(parse(budgetSchema, { title: "T", items: [{ ...item, unit_price: "" }] }).ok).toBe(false);
  });

  it("builds the WhatsApp text", () => {
    const text = whatsappBudgetText(
      {
        organizationName: "Azul", clientName: "X", number: 7, title: "Areia", issuedOn: "2026-11-28",
        validUntil: "2026-12-31", notes: null, items: [], discount: 0, total: 200,
      },
      "https://pdf"
    );
    expect(text).toContain("Nº 0007");
    expect(text).toContain("31/12/2026");
    expect(text).toContain("https://pdf");
  });
});

describe("months", () => {
  it("validates, moves and measures months", () => {
    expect([isMonth("2026-12"), isMonth("2026-13"), isMonth(undefined)]).toEqual([true, false, false]);
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(addMonths("2026-01", -1)).toBe("2025-12");
    expect([daysInMonth("2026-02"), daysInMonth("2028-02")]).toEqual([28, 29]);
    expect(monthRange("2026-11")).toEqual({ from: "2026-11-01T03:00:00.000Z", to: "2026-12-01T03:00:00.000Z" });
  });
});

describe("profit", () => {
  const visit = (v: Partial<VisitCostRow>): VisitCostRow => ({
    visit_id: "v", pool_id: "pool", client_id: "c1", technician_id: "t1",
    check_in_at: "2026-11-10T12:00:00Z", check_out_at: "2026-11-10T13:30:00Z",
    price: null, labor_cost_per_hour: 40, fixed_cost: 15, other_cost: 0, notes: null,
    material_cost: 25, material_count: 1, material_unpriced: 0, ...v,
  });

  it("adds material, labor by the minute, fixed and other costs", () => {
    expect(visitCost(visit({ other_cost: 10 }))).toMatchObject({ minutes: 90, labor: 60, total: 110, complete: true });
  });

  it("leaves unknown parts out and says so; zero is a known value", () => {
    expect(visitCost(visit({ labor_cost_per_hour: null }))).toMatchObject({ labor: null, total: 40, complete: false });
    expect(visitCost(visit({ fixed_cost: null })).complete).toBe(false);
    expect(visitCost(visit({ material_unpriced: 1 })).complete).toBe(false);
    expect(visitCost(visit({ labor_cost_per_hour: 0, fixed_cost: 0 }))).toMatchObject({ total: 25, complete: true });
  });

  it("prorates contracts by active days, both ends included", () => {
    const c = { monthly_price: 300, starts_on: "2026-11-16", ends_on: null as string | null };
    expect(contractRevenue(c, "2026-10")).toBe(0);
    expect(contractRevenue(c, "2026-11")).toBe(150);
    expect(contractRevenue(c, "2026-12")).toBe(300);
    expect(contractRevenue({ ...c, ends_on: "2026-11-16" }, "2026-11")).toBe(10);
    expect(contractRevenue({ ...c, ends_on: "2026-11-30" }, "2026-12")).toBe(0);
  });

  it("a price change (end + new contract the next day) never overlaps", () => {
    const before = contractRevenue({ monthly_price: 300, starts_on: "2026-01-01", ends_on: "2026-11-10" }, "2026-11");
    const after = contractRevenue({ monthly_price: 600, starts_on: "2026-11-11", ends_on: null }, "2026-11");
    expect(before + after).toBe(100 + 400);
  });

  it("summarizes the month; clients add up to the total", () => {
    const s = summarizeMonth({
      month: "2026-11",
      visits: [
        visit({ visit_id: "a", price: 180 }),
        visit({ visit_id: "b", client_id: "c2", technician_id: null, labor_cost_per_hour: null, material_unpriced: 2 }),
      ],
      loose: [{ client_id: null, material_cost: 5, material_count: 2, material_unpriced: 1 }],
      contracts: [{ id: "k", client_id: "c2", description: "", monthly_price: 300, starts_on: "2026-01-01", ends_on: null }],
      budgets: [{ client_id: "c1", total: 200 }],
    });
    expect(s.revenue).toEqual({ contracts: 300, visits: 180, budgets: 200, total: 680 });
    expect(s.cost).toEqual({ material: 50, looseMaterial: 5, labor: 60, fixed: 30, other: 0, total: 145 });
    expect(s.result).toBe(535);
    expect(s.margin).toBeCloseTo(535 / 680);
    expect(s.missing).toEqual({ unpricedApplications: 3, visitsWithoutLabor: 1, visitsWithoutFixed: 0 });
    expect(s.incomplete).toBe(true);
    expect(s.byClient.map((c) => [c.clientId, c.result])).toEqual([["c1", 280], ["c2", 260], [null, -5]]);
    expect(s.byTechnician).toContainEqual({ technicianId: "t1", visits: 1, minutes: 90, cost: 100 });
  });

  it("has no margin without revenue", () => {
    const s = summarizeMonth({ month: "2026-11", visits: [visit({})], loose: [], contracts: [], budgets: [] });
    expect(s.margin).toBeNull();
    expect(s.result).toBe(-100);
    expect(s.incomplete).toBe(false);
  });
});

describe("audit", () => {
  const entry = { id: "1", actor_id: null, row_id: null, at: "" };
  it("describes changes and ignores unknown columns", () => {
    expect(
      describeAudit({ ...entry, table_name: "budgets", action: "UPDATE", diff: { status: ["sent", "approved"], sent_at: [null, "x"] } })
    ).toEqual({ title: "Orçamento: alterado", changes: ["situação: enviado → aprovado"] });
    expect(
      describeAudit({ ...entry, table_name: "service_contracts", action: "INSERT", diff: { monthly_price: 300, ends_on: null } }).changes
    ).toEqual(["valor mensal: 300"]);
    expect(describeAudit({ ...entry, table_name: "x", action: "DELETE", diff: null })).toEqual({ title: "x: excluído", changes: [] });
  });
});

describe("schemas", () => {
  const valid = { name: "Cloro", category: "chlorine", unit: "kg", quantity: "5", min_quantity: "2,5", expiration_date: "2027-01-01" };

  it("product edit only sends columns granted by migration 019 (never quantity)", () => {
    const r = parseForm(productUpdateSchema, form(valid));
    expect(r.ok).toBe(true);
    const allowed = new Set<string>(PRODUCT_UPDATABLE_COLUMNS);
    if (r.ok) expect(Object.keys(r.data).filter((k) => !allowed.has(k))).toEqual([]);
    expect(parseForm(productSchema, form(valid))).toMatchObject({ ok: true, data: { quantity: 5, min_quantity: 2.5 } });
  });

  it("PRODUCT_UPDATABLE_COLUMNS matches the GRANT in migration 019", () => {
    const grant = MIGRATION.match(/GRANT UPDATE \(([^)]+)\)\s+ON public\.products TO authenticated/)?.[1] ?? "";
    expect(grant.split(",").map((c) => c.trim()).sort()).toEqual([...PRODUCT_UPDATABLE_COLUMNS].sort());
  });

  it("blank and zero costs are different", () => {
    expect(parseForm(costSettingsSchema, form({ labor_cost_per_hour: "", visit_fixed_cost: "0" }))).toEqual({
      ok: true,
      data: { labor_cost_per_hour: null, visit_fixed_cost: 0 },
    });
    expect(parseForm(visitFinancialsSchema, form({ price: "180,50", other_cost: "" }))).toMatchObject({
      ok: true,
      data: { price: 180.5, other_cost: 0, labor_cost_per_hour: null },
    });
  });

  it("rejects bad entries and contracts", () => {
    const key = "3f2b8c1e-5d4a-4e6b-9c7d-1a2b3c4d5e6f";
    expect(parseForm(stockEntrySchema, form({ quantity: "0", unit: "kg", idempotency_key: key })).ok).toBe(false);
    expect(parseForm(stockEntrySchema, form({ quantity: "1", unit: "kg", idempotency_key: key })).ok).toBe(true);
    expect(
      parseForm(contractSchema, form({ description: "M", monthly_price: "300", starts_on: "2026-02-01", ends_on: "2026-01-31" }))
    ).toEqual({ ok: false, error: "O término não pode ser antes do início" });
  });
});
