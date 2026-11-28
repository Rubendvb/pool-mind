// Visit report (Fase 13): the data shown in the PDF and in the WhatsApp message.
// Pure: status comes from the chemistry engine, never recomputed here.

import { buildParameters, overallStatus } from "@/lib/chemistry";
import type { Measurement, ParameterStatus, PoolType } from "@/types";
import { dayKey, formatDayLabel, formatTimeBR, visitDurationMin } from "./agenda";
import { checklistLabels } from "./visit";

export interface ReportApplication {
  product_name: string;
  quantity_used: number;
  unit: string;
  applied_at: string;
}

export interface VisitReportInput {
  organizationName: string;
  clientName: string | null;
  propertyLabel: string | null;
  poolName: string;
  poolType: PoolType;
  volume: number;
  technicianEmail: string | null;
  visit: {
    scheduled_for: string;
    check_in_at: string | null;
    check_out_at: string | null;
    checklist: string[];
    notes: string | null;
  };
  before: Measurement | null;
  after: Measurement | null;
  applications: ReportApplication[];
}

export interface ReportParameterRow {
  key: string;
  label: string;
  unit: string;
  ideal: string | null;
  before: number | null;
  after: number | null;
  statusBefore: ParameterStatus;
  statusAfter: ParameterStatus;
}

export interface VisitReport {
  title: string;
  organizationName: string;
  clientName: string | null;
  propertyLabel: string | null;
  poolName: string;
  volume: number;
  technicianEmail: string | null;
  dateLabel: string;
  timeLabel: string;
  durationMin: number | null;
  parameters: ReportParameterRow[];
  /** Status of the water when the technician left (after, or before when there is no after) */
  finalStatus: ParameterStatus;
  checklist: string[];
  applications: ReportApplication[];
  notes: string | null;
}

export const STATUS_TEXT: Record<ParameterStatus, string> = {
  ok: "Dentro da faixa",
  warning: "Atenção",
  danger: "Fora da faixa",
  unknown: "Não medido",
};

export function buildVisitReport(input: VisitReportInput): VisitReport {
  const ctx = { poolType: input.poolType };
  const before = input.before ? buildParameters(input.before, ctx) : [];
  const after = input.after ? buildParameters(input.after, ctx) : [];

  // Rows in engine order, union of both readings
  const keys: string[] = [];
  for (const p of [...before, ...after]) if (!keys.includes(p.key)) keys.push(p.key);

  const parameters = keys.map((key): ReportParameterRow => {
    const b = before.find((p) => p.key === key);
    const a = after.find((p) => p.key === key);
    const ref = a ?? b!;
    return {
      key,
      label: ref.label,
      unit: ref.unit,
      ideal: ref.informational ? null : `${ref.ideal.min}–${ref.ideal.max}`,
      before: b?.value ?? null,
      after: a?.value ?? null,
      statusBefore: b?.status ?? "unknown",
      statusAfter: a?.status ?? "unknown",
    };
  });

  const finalParams = after.length ? after : before;
  const startedAt = input.visit.check_in_at ?? input.visit.scheduled_for;

  return {
    title: `Relatório de atendimento — ${input.poolName}`,
    organizationName: input.organizationName,
    clientName: input.clientName,
    propertyLabel: input.propertyLabel,
    poolName: input.poolName,
    volume: input.volume,
    technicianEmail: input.technicianEmail,
    dateLabel: formatDayLabel(dayKey(startedAt)),
    timeLabel: input.visit.check_out_at
      ? `${formatTimeBR(startedAt)}–${formatTimeBR(input.visit.check_out_at)}`
      : formatTimeBR(startedAt),
    durationMin: visitDurationMin(input.visit.check_in_at, input.visit.check_out_at),
    parameters,
    finalStatus: finalParams.length ? overallStatus(finalParams) : "unknown",
    checklist: checklistLabels(input.visit.checklist),
    applications: input.applications,
    notes: input.visit.notes,
  };
}

function fmt(n: number | null, unit: string): string {
  if (n === null) return "—";
  return `${String(n).replace(".", ",")}${unit ? ` ${unit}` : ""}`;
}

/** Short WhatsApp message: date, final status, key readings and the PDF link */
export function whatsappReportText(report: VisitReport, pdfUrl: string | null): string {
  const lines = [
    `*${report.organizationName}* — atendimento em ${report.poolName}`,
    `${report.dateLabel}, ${report.timeLabel}`,
    `Situação da água na saída: ${STATUS_TEXT[report.finalStatus]}`,
  ];
  const core = report.parameters.filter((p) => ["ph", "chlorine", "alkalinity"].includes(p.key));
  for (const p of core) lines.push(`• ${p.label}: ${fmt(p.before, p.unit)} → ${fmt(p.after, p.unit)}`);
  if (report.applications.length) {
    lines.push(`Produtos aplicados: ${report.applications.map((a) => `${a.product_name} (${fmt(a.quantity_used, a.unit)})`).join(", ")}`);
  }
  if (report.checklist.length) lines.push(`Serviços: ${report.checklist.join(", ")}`);
  if (pdfUrl) lines.push("", `Relatório completo (PDF, link válido por 7 dias): ${pdfUrl}`);
  return lines.join("\n");
}

/** Storage path of a visit's PDF (bucket visit-reports; first folder = organization) */
export function reportPath(organizationId: string, visitId: string): string {
  return `${organizationId}/${visitId}.pdf`;
}
