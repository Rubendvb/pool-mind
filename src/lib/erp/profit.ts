// Visit cost and monthly profitability (Fase 14). Pure. Nothing is guessed: a
// missing price or rate is left out of the sum AND counted in `missing`, so the
// UI can say that the real cost is higher.

import { dayRange, visitDurationMin } from "@/lib/fieldService";

export interface VisitCostRow {
  visit_id: string;
  pool_id: string;
  client_id: string | null;
  technician_id: string | null;
  check_in_at: string;
  check_out_at: string;
  price: number | null;
  labor_cost_per_hour: number | null;
  fixed_cost: number | null;
  other_cost: number;
  notes: string | null;
  material_cost: number;
  material_count: number;
  material_unpriced: number;
}

export interface LooseCostRow {
  client_id: string | null;
  material_cost: number;
  material_count: number;
  material_unpriced: number;
}

export interface Contract {
  id: string;
  client_id: string;
  description: string;
  monthly_price: number;
  starts_on: string;
  ends_on: string | null;
}

export interface CompletedBudget {
  client_id: string;
  total: number;
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

// ─── Months ("YYYY-MM", Brazil) ───────────────────────────────────────────────

export function isMonth(value: string | undefined): value is string {
  return !!value && /^20\d{2}-(0[1-9]|1[0-2])$/.test(value);
}

export function addMonths(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

export function daysInMonth(month: string): number {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** [from, to) instants of the month in Brazil */
export function monthRange(month: string): { from: string; to: string } {
  return dayRange(`${month}-01`, daysInMonth(month));
}

/** "novembro de 2026" */
export function formatMonth(month: string): string {
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", month: "long", year: "numeric" }).format(
    new Date(`${month}-01T12:00:00Z`)
  );
}

// ─── Costs ─────────────────────────────────────────────────────────────────────

export interface VisitCost {
  minutes: number;
  material: number;
  /** null = hourly rate not informed */
  labor: number | null;
  /** null = fixed cost not informed */
  fixed: number | null;
  other: number;
  /** Sum of the known parts */
  total: number;
  /** true when every part is known */
  complete: boolean;
}

export function visitCost(row: VisitCostRow): VisitCost {
  const minutes = visitDurationMin(row.check_in_at, row.check_out_at) ?? 0;
  const labor = row.labor_cost_per_hour === null ? null : round2((row.labor_cost_per_hour * minutes) / 60);
  const material = round2(row.material_cost);
  return {
    minutes,
    material,
    labor,
    fixed: row.fixed_cost,
    other: row.other_cost,
    total: round2(material + (labor ?? 0) + (row.fixed_cost ?? 0) + row.other_cost),
    complete: labor !== null && row.fixed_cost !== null && row.material_unpriced === 0,
  };
}

/** Contract revenue of a month, by the days it was active (both ends included) */
export function contractRevenue(contract: Pick<Contract, "monthly_price" | "starts_on" | "ends_on">, month: string): number {
  const total = daysInMonth(month);
  const first = `${month}-01`;
  const last = `${month}-${String(total).padStart(2, "0")}`;
  const start = contract.starts_on > first ? contract.starts_on : first;
  const end = contract.ends_on !== null && contract.ends_on < last ? contract.ends_on : last;
  if (start > end) return 0;
  const days = Number(end.slice(8)) - Number(start.slice(8)) + 1;
  return round2((contract.monthly_price * days) / total);
}

// ─── Month summary ───────────────────────────────────────────────────────────

export interface ProfitLine {
  revenue: number;
  cost: number;
  result: number;
  visits: number;
}

export interface MonthSummary {
  revenue: { contracts: number; visits: number; budgets: number; total: number };
  cost: { material: number; looseMaterial: number; labor: number; fixed: number; other: number; total: number };
  result: number;
  /** result ÷ revenue (0–1); null without revenue */
  margin: number | null;
  missing: { unpricedApplications: number; visitsWithoutLabor: number; visitsWithoutFixed: number };
  /** true = some cost is unknown, so the real result is lower or equal */
  incomplete: boolean;
  /** client id (null = no client) → line, best result first */
  byClient: ({ clientId: string | null } & ProfitLine)[];
  /** Work and cost only: revenue belongs to the client, not to who went there */
  byTechnician: { technicianId: string | null; visits: number; minutes: number; cost: number }[];
}

export function summarizeMonth(input: {
  month: string;
  visits: VisitCostRow[];
  loose: LooseCostRow[];
  contracts: Contract[];
  budgets: CompletedBudget[];
}): MonthSummary {
  const clients = new Map<string | null, { revenue: number; cost: number; visits: number }>();
  const techs = new Map<string | null, { visits: number; minutes: number; cost: number }>();
  const client = (id: string | null) => {
    let line = clients.get(id);
    if (!line) clients.set(id, (line = { revenue: 0, cost: 0, visits: 0 }));
    return line;
  };

  const revenue = { contracts: 0, visits: 0, budgets: 0 };
  const cost = { material: 0, looseMaterial: 0, labor: 0, fixed: 0, other: 0 };
  const missing = { unpricedApplications: 0, visitsWithoutLabor: 0, visitsWithoutFixed: 0 };

  for (const c of input.contracts) {
    const value = contractRevenue(c, input.month);
    if (value === 0) continue;
    revenue.contracts += value;
    client(c.client_id).revenue += value;
  }
  for (const b of input.budgets) {
    revenue.budgets += b.total;
    client(b.client_id).revenue += b.total;
  }
  for (const v of input.visits) {
    const c = visitCost(v);
    const line = client(v.client_id);
    line.visits += 1;
    line.revenue += v.price ?? 0;
    line.cost += c.total;
    revenue.visits += v.price ?? 0;
    cost.material += c.material;
    cost.labor += c.labor ?? 0;
    cost.fixed += c.fixed ?? 0;
    cost.other += c.other;
    missing.unpricedApplications += v.material_unpriced;
    if (c.labor === null) missing.visitsWithoutLabor += 1;
    if (c.fixed === null) missing.visitsWithoutFixed += 1;

    const tech = techs.get(v.technician_id) ?? { visits: 0, minutes: 0, cost: 0 };
    techs.set(v.technician_id, { visits: tech.visits + 1, minutes: tech.minutes + c.minutes, cost: tech.cost + c.total });
  }
  for (const l of input.loose) {
    const value = round2(l.material_cost);
    cost.looseMaterial += value;
    missing.unpricedApplications += l.material_unpriced;
    client(l.client_id).cost += value;
  }

  const totalRevenue = round2(revenue.contracts + revenue.visits + revenue.budgets);
  const totalCost = round2(cost.material + cost.looseMaterial + cost.labor + cost.fixed + cost.other);
  const result = round2(totalRevenue - totalCost);

  return {
    revenue: {
      contracts: round2(revenue.contracts),
      visits: round2(revenue.visits),
      budgets: round2(revenue.budgets),
      total: totalRevenue,
    },
    cost: {
      material: round2(cost.material),
      looseMaterial: round2(cost.looseMaterial),
      labor: round2(cost.labor),
      fixed: round2(cost.fixed),
      other: round2(cost.other),
      total: totalCost,
    },
    result,
    margin: totalRevenue > 0 ? result / totalRevenue : null,
    missing,
    incomplete: missing.unpricedApplications + missing.visitsWithoutLabor + missing.visitsWithoutFixed > 0,
    byClient: [...clients.entries()]
      .map(([clientId, l]) => ({
        clientId,
        revenue: round2(l.revenue),
        cost: round2(l.cost),
        result: round2(l.revenue - l.cost),
        visits: l.visits,
      }))
      .sort((a, b) => b.result - a.result),
    byTechnician: [...techs.entries()]
      .map(([technicianId, t]) => ({ technicianId, visits: t.visits, minutes: t.minutes, cost: round2(t.cost) }))
      .sort((a, b) => b.visits - a.visits),
  };
}
