import { BUDGET_STATUS_META, type BudgetStatus } from "@/lib/erp";

const TONE = {
  info: "bg-ocean-500/20 text-ocean-200",
  warning: "bg-status-warning/20 text-status-warning",
  ok: "bg-status-ok/20 text-status-ok",
  muted: "bg-white/10 text-ocean-300",
};

export function BudgetStatusBadge({ status, expired = false }: { status: BudgetStatus; expired?: boolean }) {
  const meta = BUDGET_STATUS_META[status];
  return (
    <span className="inline-flex flex-wrap gap-1 justify-end">
      <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full whitespace-nowrap ${TONE[meta.tone]}`}>
        <span aria-hidden>{meta.icon} </span>{meta.label}
      </span>
      {expired && (
        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full whitespace-nowrap bg-status-danger/20 text-status-danger">
          <span aria-hidden>⏰ </span>Vencido
        </span>
      )}
    </span>
  );
}
