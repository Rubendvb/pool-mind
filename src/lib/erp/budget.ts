// Budgets (orçamentos, Fase 14). Pure. The database is the authority on totals
// and transitions (save_budget / set_budget_status, migration 019).

import { formatCurrency } from "@/lib/finance";

export const BUDGET_STATUSES = ["draft", "sent", "approved", "rejected", "done"] as const;
export type BudgetStatus = (typeof BUDGET_STATUSES)[number];

export const MAX_BUDGET_ITEMS = 50;

/** Keep in sync with set_budget_status (migration 019) */
export const BUDGET_TRANSITIONS: Record<BudgetStatus, readonly BudgetStatus[]> = {
  draft: ["sent"],
  sent: ["approved", "rejected", "draft"],
  approved: ["done", "rejected"],
  rejected: ["draft"],
  done: ["approved"],
};

/** Label + icon + tone: status is never shown by color alone */
export const BUDGET_STATUS_META: Record<BudgetStatus, { label: string; icon: string; tone: "info" | "warning" | "ok" | "muted" }> = {
  draft: { label: "Rascunho", icon: "✏️", tone: "muted" },
  sent: { label: "Enviado", icon: "📨", tone: "info" },
  approved: { label: "Aprovado", icon: "👍", tone: "warning" },
  rejected: { label: "Recusado", icon: "✖️", tone: "muted" },
  done: { label: "Concluído", icon: "✅", tone: "ok" },
};

/** Text of the button that moves a budget from one status to another */
export function transitionLabel(from: BudgetStatus, to: BudgetStatus): string {
  if (to === "sent") return "Marcar como enviado";
  if (to === "draft") return "Reabrir para editar";
  if (to === "rejected") return from === "approved" ? "Cliente desistiu" : "Cliente recusou";
  if (to === "done") return "Serviço concluído";
  return from === "done" ? "Desfazer conclusão" : "Cliente aprovou";
}

export interface BudgetLine {
  quantity: number;
  unit_price: number;
}

const cents = (n: number) => Math.round((n + Number.EPSILON) * 100);

/**
 * Line total with the same rounding as the database: quantity to 3 decimals,
 * price to 2, then the product to 2. Integer math avoids 1.005-style errors.
 */
export function lineTotal(line: BudgetLine): number {
  const milli = Math.round(line.quantity * 1000);
  return Math.round((milli * cents(line.unit_price)) / 1000) / 100;
}

export function budgetSubtotal(lines: BudgetLine[]): number {
  return lines.reduce((sum, l) => sum + cents(lineTotal(l)), 0) / 100;
}

/** An open budget whose validity passed (YYYY-MM-DD, the last day still counts) */
export function isBudgetExpired(b: { status: BudgetStatus; valid_until: string | null }, today: string): boolean {
  return (b.status === "draft" || b.status === "sent") && b.valid_until !== null && b.valid_until < today;
}

/** "30/12/2026" from YYYY-MM-DD (no timezone shift) */
export function formatDay(day: string): string {
  return day.split("-").reverse().join("/");
}

export const budgetNumber = (n: number) => `Nº ${String(n).padStart(4, "0")}`;

export interface BudgetDocument {
  organizationName: string;
  clientName: string;
  number: number;
  title: string;
  issuedOn: string;
  validUntil: string | null;
  notes: string | null;
  items: { kind: "service" | "product"; description: string; quantity: number; unit_price: number; line_total: number }[];
  discount: number;
  total: number;
}

export function whatsappBudgetText(doc: BudgetDocument, pdfUrl: string): string {
  const lines = [
    `*${doc.organizationName}* — orçamento ${budgetNumber(doc.number)}`,
    `${doc.title}: ${formatCurrency(doc.total)}`,
  ];
  if (doc.validUntil) lines.push(`Válido até ${formatDay(doc.validUntil)}`);
  lines.push("", `Orçamento completo (PDF, link válido por 7 dias): ${pdfUrl}`);
  return lines.join("\n");
}

/** Storage path of the PDF (bucket budget-documents; first folder = organization) */
export function budgetPath(organizationId: string, budgetId: string): string {
  return `${organizationId}/${budgetId}.pdf`;
}
