import {
  EQUIPMENT_KIND_LABEL,
  FILTER_CLEANING_KINDS,
  FILTER_MEDIA_LABEL,
  MAINTENANCE_KIND_LABEL,
  PRESSURE_STATUS_TEXT,
  TREATMENT_KIND_LABEL,
  formatKgf,
  maintenanceKindsFor,
  pressureStatus,
  pumpHours,
  taskPresetsFor,
  type PressureStatusKind,
} from "@/lib/equipment";
import type { EquipmentLogs } from "@/lib/supabase/queries";
import type { PoolEquipment } from "@/types";
import { formatDateTimeBR } from "@/lib/utils/date";
import { EquipmentFormButton } from "./EquipmentFormButton";
import {
  DeleteEquipmentButton,
  DeleteLogButton,
  EquipmentTaskButton,
  MaintenanceLogButton,
  PressureLogButton,
  RuntimeLogButton,
} from "./EquipmentActions";

const STATUS_CLS: Record<PressureStatusKind, string> = {
  ok: "text-status-ok border-status-ok/30 bg-status-ok/10",
  backwash: "text-status-danger border-status-danger/30 bg-status-danger/10",
  low: "text-status-warning border-status-warning/30 bg-status-warning/10",
  cleaned: "text-ocean-200 border-ocean-500/30 bg-ocean-500/10",
  no_baseline: "text-ocean-300 border-white/10 bg-white/5",
  no_reading: "text-ocean-300 border-white/10 bg-white/5",
};

const fmtNum = (n: number, digits = 1) => n.toLocaleString("pt-BR", { maximumFractionDigits: digits });
const fmtDate = (d: string) => d.split("-").reverse().join("/");

function Spec({ label, value }: { label: string; value: string | null }) {
  if (!value) return null;
  return (
    <div className="flex justify-between gap-2 text-xs">
      <dt className="text-ocean-400">{label}</dt>
      <dd className="text-ocean-200 text-right">{value}</dd>
    </div>
  );
}

export function EquipmentCard({
  equipment: e,
  logs,
  today,
  poolName,
  canWrite = true,
}: {
  equipment: PoolEquipment;
  logs: EquipmentLogs;
  today: string;
  poolName: string;
  /** false for read-only members of a shared pool */
  canWrite?: boolean;
}) {
  const kind = EQUIPMENT_KIND_LABEL[e.kind];
  const pressure = logs.pressure.filter((l) => l.equipment_id === e.id);
  const maintenance = logs.maintenance.filter((l) => l.equipment_id === e.id);
  const runtime = logs.runtime.filter((l) => l.equipment_id === e.id);
  const presets = taskPresetsFor(e.kind, e.filter_media);

  const latestPressure = pressure[0] ? Number(pressure[0].pressure_kgf) : null;
  const baseline = e.clean_pressure_kgf !== null ? Number(e.clean_pressure_kgf) : null;
  const lastCleaning = maintenance.find((l) => (FILTER_CLEANING_KINDS as readonly string[]).includes(l.kind));
  const status =
    e.kind === "filter"
      ? pressureStatus(latestPressure, baseline, {
          latestAt: pressure[0]?.measured_at ?? null,
          lastCleaningAt: lastCleaning?.performed_at ?? null,
        })
      : null;
  const hours =
    e.kind === "pump"
      ? pumpHours(Number(e.hour_meter_offset), runtime, today, { loggedTotal: logs.runtimeTotals ? (logs.runtimeTotals[e.id] ?? 0) : null })
      : null;

  return (
    <article className="glass p-4 flex flex-col gap-3" aria-labelledby={`eq-${e.id}`}>
      <header className="flex items-start justify-between gap-2">
        <div>
          <p className="text-[11px] uppercase tracking-wider text-ocean-400">
            <span aria-hidden>{kind.icon}</span> {kind.label}
          </p>
          <h3 id={`eq-${e.id}`} className="text-base font-semibold text-white">
            {e.name}
          </h3>
          {(e.brand || e.model) && (
            <p className="text-xs text-ocean-400">{[e.brand, e.model].filter(Boolean).join(" · ")}</p>
          )}
        </div>
        {canWrite && <div className="flex gap-1.5 shrink-0">
          <EquipmentFormButton
            poolId={e.pool_id}
            equipment={e}
            className="glass px-3 py-1.5 text-xs font-semibold text-ocean-300 hover:text-white transition-colors rounded-lg"
          />
          <DeleteEquipmentButton equipmentId={e.id} name={e.name} />
        </div>}
      </header>

      <dl className="flex flex-col gap-1">
        <Spec label="Vazão nominal" value={e.nominal_flow_m3h !== null ? `${fmtNum(Number(e.nominal_flow_m3h))} m³/h` : null} />
        <Spec label="Potência" value={e.power_cv !== null ? `${fmtNum(Number(e.power_cv), 2)} cv` : null} />
        <Spec label="Elemento filtrante" value={e.filter_media ? FILTER_MEDIA_LABEL[e.filter_media] : null} />
        <Spec label="Vazão máxima" value={e.filter_max_flow_m3h !== null ? `${fmtNum(Number(e.filter_max_flow_m3h))} m³/h` : null} />
        <Spec label="Pressão de filtro limpo" value={baseline !== null ? formatKgf(baseline) : null} />
        <Spec label="Sistema" value={e.treatment_kind ? TREATMENT_KIND_LABEL[e.treatment_kind] : null} />
        <Spec label="Instalado em" value={e.installed_at ? fmtDate(e.installed_at) : null} />
      </dl>
      {e.notes && <p className="text-xs text-ocean-300 whitespace-pre-line">{e.notes}</p>}

      {status && (
        <div className={`border rounded-xl p-3 flex flex-col gap-1 ${STATUS_CLS[status.kind]}`} role="status">
          <p className="text-sm font-semibold">
            <span aria-hidden>{PRESSURE_STATUS_TEXT[status.kind].icon}</span> {PRESSURE_STATUS_TEXT[status.kind].label}
            {status.latest !== null && <span className="font-normal"> · {formatKgf(status.latest)}</span>}
          </p>
          <p className="text-xs text-ocean-200 leading-snug">{PRESSURE_STATUS_TEXT[status.kind].hint}</p>
          {status.backwashAt !== null && (
            <p className="text-[11px] text-ocean-300">
              Limpeza indicada a partir de {formatKgf(status.backwashAt)} (filtro limpo + aumento de referência — confira o manual).
            </p>
          )}
        </div>
      )}

      {hours && (
        <div className="grid grid-cols-2 gap-2">
          <div className="bg-white/5 rounded-xl p-3">
            <p className="text-[11px] text-ocean-400">Horas acumuladas</p>
            <p className="text-lg font-semibold text-white">{fmtNum(hours.totalHours)} h</p>
          </div>
          <div className="bg-white/5 rounded-xl p-3">
            <p className="text-[11px] text-ocean-400">Média (últimos 7 dias)</p>
            <p className="text-lg font-semibold text-white">
              {hours.recentAverage !== null ? `${fmtNum(hours.recentAverage)} h/dia` : "—"}
            </p>
            {hours.recentAverage !== null && (
              <p className="text-[10px] text-ocean-400">{hours.recentDays} dia(s) registrado(s)</p>
            )}
          </div>
        </div>
      )}

      {canWrite && <div className="flex flex-wrap gap-2">
        {e.kind === "filter" && <PressureLogButton equipmentId={e.id} />}
        {e.kind === "pump" && <RuntimeLogButton equipmentId={e.id} today={today} />}
        <MaintenanceLogButton equipmentId={e.id} kinds={maintenanceKindsFor(e.kind, e.filter_media)} />
      </div>}

      {pressure.length > 0 && (
        <LogList title="Pressão">
          {pressure.slice(0, 5).map((l) => (
            <LogRow key={l.id} left={formatDateTimeBR(l.measured_at)} right={formatKgf(Number(l.pressure_kgf))} notes={l.notes}>
              {canWrite && <DeleteLogButton type="pressure" logId={l.id} />}
            </LogRow>
          ))}
        </LogList>
      )}

      {runtime.length > 0 && (
        <LogList title="Horas de funcionamento">
          {runtime.slice(0, 7).map((l) => (
            <LogRow key={l.id} left={fmtDate(l.run_date)} right={`${fmtNum(Number(l.hours), 2)} h`} notes={l.notes}>
              {canWrite && <DeleteLogButton type="runtime" logId={l.id} />}
            </LogRow>
          ))}
        </LogList>
      )}

      {maintenance.length > 0 && (
        <LogList title="Manutenções">
          {maintenance.slice(0, 5).map((l) => (
            <LogRow key={l.id} left={formatDateTimeBR(l.performed_at)} right={MAINTENANCE_KIND_LABEL[l.kind]} notes={l.notes}>
              {canWrite && <DeleteLogButton type="maintenance" logId={l.id} />}
            </LogRow>
          ))}
        </LogList>
      )}

      {presets.length > 0 && (
        <div className="border-t border-white/5 pt-3 flex flex-col gap-2">
          <p className="text-[11px] uppercase tracking-wider text-ocean-400">Tarefas sugeridas</p>
          {presets.map((p) => (
            <EquipmentTaskButton key={p} equipmentId={e.id} equipmentName={e.name} poolName={poolName} preset={p} />
          ))}
        </div>
      )}
    </article>
  );
}

function LogList({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h4 className="text-[11px] uppercase tracking-wider text-ocean-400 mb-1">{title}</h4>
      <ul className="divide-y divide-white/5 bg-white/5 rounded-xl">{children}</ul>
    </section>
  );
}

function LogRow({
  left,
  right,
  notes,
  children,
}: {
  left: string;
  right: string;
  notes: string | null;
  children: React.ReactNode;
}) {
  return (
    <li className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
      <div className="min-w-0">
        <span className="text-ocean-300">{left}</span>
        {notes && <p className="text-[11px] text-ocean-400 truncate">{notes}</p>}
      </div>
      <div className="flex items-center gap-1 shrink-0">
        <span className="text-ocean-100 font-medium">{right}</span>
        {children}
      </div>
    </li>
  );
}
