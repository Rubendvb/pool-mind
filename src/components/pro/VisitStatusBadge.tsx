import { VISIT_STATUS_META, type VisitStatus } from "@/lib/fieldService";

const TONE = {
  info: "text-status-info border-status-info/40 bg-status-info/10",
  warning: "text-status-warning border-status-warning/40 bg-status-warning/10",
  ok: "text-status-ok border-status-ok/40 bg-status-ok/10",
  muted: "text-ocean-400 border-white/15 bg-white/5",
} as const;

/** Visit status as icon + text (never color alone) */
export function VisitStatusBadge({ status, overdue = false }: { status: VisitStatus; overdue?: boolean }) {
  if (overdue) {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full border text-status-danger border-status-danger/40 bg-status-danger/10">
        <span aria-hidden>⚠</span>Atrasado
      </span>
    );
  }
  const meta = VISIT_STATUS_META[status];
  return (
    <span className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full border ${TONE[meta.tone]}`}>
      <span aria-hidden>{meta.icon}</span>
      {meta.label}
    </span>
  );
}
