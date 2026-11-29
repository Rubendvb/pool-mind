// Readable lines for the audit log (Fase 14, migration 019). Pure.

export interface AuditEntry {
  id: string;
  actor_id: string | null;
  table_name: string;
  row_id: string | null;
  action: "INSERT" | "UPDATE" | "DELETE";
  diff: unknown;
  at: string;
}

const TABLES: Record<string, string> = {
  budgets: "Orçamento",
  service_contracts: "Contrato",
  visit_financials: "Custos do atendimento",
  org_cost_settings: "Custos padrão",
  memberships: "Equipe",
};

const ACTIONS: Record<AuditEntry["action"], string> = { INSERT: "criado", UPDATE: "alterado", DELETE: "excluído" };

const FIELDS: Record<string, string> = {
  status: "situação",
  title: "título",
  total: "total",
  discount: "desconto",
  valid_until: "validade",
  monthly_price: "valor mensal",
  description: "descrição",
  starts_on: "início",
  ends_on: "término",
  price: "preço cobrado",
  labor_cost_per_hour: "custo da hora",
  fixed_cost: "custo fixo",
  visit_fixed_cost: "custo fixo por atendimento",
  other_cost: "outros custos",
  role: "papel",
};

const VALUES: Record<string, string> = {
  draft: "rascunho",
  sent: "enviado",
  approved: "aprovado",
  rejected: "recusado",
  done: "concluído",
  owner: "dono(a)",
  admin: "administrador(a)",
  technician: "técnico(a)",
};

function fmt(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "number") return value.toLocaleString("pt-BR");
  return VALUES[String(value)] ?? String(value);
}

/** Title + changed fields ("valor mensal: 100 → 120"); unknown columns are left out */
export function describeAudit(entry: AuditEntry): { title: string; changes: string[] } {
  const title = `${TABLES[entry.table_name] ?? entry.table_name}: ${ACTIONS[entry.action]}`;
  const diff = entry.diff && typeof entry.diff === "object" ? (entry.diff as Record<string, unknown>) : {};
  const changes = Object.entries(FIELDS).flatMap(([key, label]) => {
    if (!(key in diff)) return [];
    const value = diff[key];
    if (entry.action === "UPDATE") {
      return Array.isArray(value) ? [`${label}: ${fmt(value[0])} → ${fmt(value[1])}`] : [];
    }
    return value === null ? [] : [`${label}: ${fmt(value)}`];
  });
  return { title, changes };
}
