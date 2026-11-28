import Link from "next/link";
import { formatTimeBR, isOverdue, dayKey, formatDayLabel } from "@/lib/fieldService";
import type { Visit } from "@/lib/supabase/queries";
import type { PoolLabel } from "@/lib/supabase/proContext";
import { VisitStatusBadge } from "./VisitStatusBadge";

/** Visit rows: time, pool, client/property, technician and status */
export function VisitList({
  visits,
  pools,
  techEmail,
  today,
  showDay = false,
}: {
  visits: Visit[];
  pools: PoolLabel[];
  techEmail: Record<string, string | null>;
  today: string;
  showDay?: boolean;
}) {
  return (
    <ul className="flex flex-col gap-2">
      {visits.map((v) => {
        const pool = pools.find((p) => p.id === v.pool_id);
        return (
          <li key={v.id}>
            <Link
              href={`/pro/atendimentos/${v.id}`}
              className="glass p-3 flex items-center gap-3 hover:bg-white/5 transition-colors"
            >
              <div className="text-center min-w-12">
                {showDay && <p className="text-[10px] text-ocean-400">{formatDayLabel(dayKey(v.scheduled_for))}</p>}
                <p className="text-sm font-semibold text-white tabular-nums">{formatTimeBR(v.scheduled_for)}</p>
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm text-white truncate">{pool?.name ?? "Piscina"}</p>
                <p className="text-[11px] text-ocean-400 truncate">
                  {pool?.group ?? "Sem cliente vinculado"}
                  {" · "}
                  {v.technician_id ? techEmail[v.technician_id] ?? "Técnico" : "Sem técnico"}
                </p>
              </div>
              <VisitStatusBadge status={v.status} overdue={isOverdue(v, today)} />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
