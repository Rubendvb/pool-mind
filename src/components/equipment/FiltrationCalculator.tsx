"use client";
import { useMemo, useState } from "react";
import { calcFiltration, flowFromBucketTest, TARGET_TURNOVERS_PER_DAY, type TurnoverEstimate } from "@/lib/equipment";
import { Field, inputCls, optionCls, selectCls } from "./fields";

interface Option {
  id: string;
  name: string;
  flow: number | null;
}

interface Props {
  volumeLiters: number;
  pumps: Option[];
  filters: Option[];
}

const MANUAL = "manual";
const fmt = (n: number, d = 1) => n.toLocaleString("pt-BR", { maximumFractionDigits: d });
const toNum = (v: string) => {
  const n = Number(v.replace(",", "."));
  return v.trim() !== "" && Number.isFinite(n) && n > 0 ? n : null;
};

function hoursLabel(h: number) {
  const whole = Math.floor(h);
  const min = Math.round((h - whole) * 60);
  if (min === 60) return `${whole + 1} h`;
  return min === 0 ? `${whole} h` : `${whole} h ${String(min).padStart(2, "0")} min`;
}

/** Turnover calculator: nominal (pump/filter labels) × effective (measured flow). Nothing is saved. */
export function FiltrationCalculator({ volumeLiters, pumps, filters }: Props) {
  const [pumpSel, setPumpSel] = useState(pumps[0]?.id ?? MANUAL);
  const [filterSel, setFilterSel] = useState(filters[0]?.id ?? MANUAL);
  const [pumpManual, setPumpManual] = useState("");
  const [filterManual, setFilterManual] = useState("");
  const [measured, setMeasured] = useState("");
  const [bucket, setBucket] = useState({ liters: "", seconds: "", returns: "1" });
  const [turnovers, setTurnovers] = useState(TARGET_TURNOVERS_PER_DAY);

  const pumpFlow = pumpSel === MANUAL ? toNum(pumpManual) : (pumps.find((p) => p.id === pumpSel)?.flow ?? null);
  const filterFlow = filterSel === MANUAL ? toNum(filterManual) : (filters.find((f) => f.id === filterSel)?.flow ?? null);
  const bucketFlow = flowFromBucketTest(
    toNum(bucket.liters) ?? 0,
    toNum(bucket.seconds) ?? 0,
    Number(bucket.returns) || 0
  );

  const result = useMemo(
    () =>
      calcFiltration({
        volumeLiters,
        pumpFlowM3h: pumpFlow,
        filterMaxFlowM3h: filterFlow,
        measuredFlowM3h: toNum(measured),
        turnoversPerDay: turnovers,
      }),
    [volumeLiters, pumpFlow, filterFlow, measured, turnovers]
  );

  return (
    <div className="flex flex-col gap-4">
      <section className="glass p-4 flex flex-col gap-3">
        <p className="text-xs text-ocean-400">
          Volume da piscina: <strong className="text-white">{fmt(volumeLiters / 1000)} m³</strong> ({volumeLiters.toLocaleString("pt-BR")} L)
        </p>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Bomba" htmlFor="filt-pump">
            <select id="filt-pump" value={pumpSel} onChange={(e) => setPumpSel(e.target.value)} className={selectCls}>
              {pumps.map((p) => (
                <option key={p.id} value={p.id} className={optionCls}>
                  {p.name}{p.flow ? ` (${fmt(p.flow)} m³/h)` : " (sem vazão)"}
                </option>
              ))}
              <option value={MANUAL} className={optionCls}>Digitar vazão</option>
            </select>
          </Field>
          <Field label="Filtro" htmlFor="filt-filter">
            <select id="filt-filter" value={filterSel} onChange={(e) => setFilterSel(e.target.value)} className={selectCls}>
              {filters.map((f) => (
                <option key={f.id} value={f.id} className={optionCls}>
                  {f.name}{f.flow ? ` (${fmt(f.flow)} m³/h)` : " (sem vazão)"}
                </option>
              ))}
              <option value={MANUAL} className={optionCls}>Digitar vazão</option>
            </select>
          </Field>
        </div>

        {(pumpSel === MANUAL || filterSel === MANUAL) && (
          <div className="grid grid-cols-2 gap-3">
            {pumpSel === MANUAL ? (
              <Field label="Vazão nominal da bomba (m³/h)" htmlFor="filt-pump-manual">
                <input id="filt-pump-manual" inputMode="decimal" value={pumpManual} onChange={(e) => setPumpManual(e.target.value)} className={inputCls} />
              </Field>
            ) : <div />}
            {filterSel === MANUAL ? (
              <Field label="Vazão máxima do filtro (m³/h)" htmlFor="filt-filter-manual">
                <input id="filt-filter-manual" inputMode="decimal" value={filterManual} onChange={(e) => setFilterManual(e.target.value)} className={inputCls} />
              </Field>
            ) : <div />}
          </div>
        )}

        <Field label="Voltas por dia (meta)" htmlFor="filt-turnovers" hint="Quantas vezes todo o volume deve passar pelo filtro por dia (referência — validar).">
          <select id="filt-turnovers" value={turnovers} onChange={(e) => setTurnovers(Number(e.target.value))} className={selectCls}>
            {[1, 1.5, 2, 3].map((t) => (
              <option key={t} value={t} className={optionCls}>{fmt(t)}×</option>
            ))}
          </select>
        </Field>
      </section>

      <ResultCard
        title="Filtração nominal"
        badge={result.nominal ? `limitada pela ${result.nominal.limitedBy === "pump" ? "bomba" : "vazão do filtro"}` : null}
        estimate={result.nominal}
        blockedReason={result.nominalBlockedReason}
        turnovers={result.turnoversPerDay}
        note="Estimativa otimista: a vazão de catálogo não considera a perda de carga da tubulação, do filtro sujo e das conexões."
      />

      <section className="glass p-4 flex flex-col gap-3">
        <h2 className="text-sm font-semibold text-white">Vazão real (medida)</h2>
        <Field label="Vazão medida (m³/h)" htmlFor="filt-measured" hint="De um medidor de vazão ou do teste do balde abaixo.">
          <input id="filt-measured" inputMode="decimal" value={measured} onChange={(e) => setMeasured(e.target.value)} className={inputCls} />
        </Field>
        <details className="bg-white/5 rounded-xl p-3">
          <summary className="text-xs text-ocean-300 cursor-pointer">Teste do balde</summary>
          <p className="text-[11px] text-ocean-400 leading-snug mt-2">
            Com a bomba em Filtrar, encoste um balde graduado em um retorno e cronometre até encher. Considera que todos os retornos
            têm vazão parecida — é uma aproximação.
          </p>
          <div className="grid grid-cols-3 gap-2 mt-2">
            <Field label="Litros" htmlFor="bucket-l">
              <input id="bucket-l" inputMode="decimal" value={bucket.liters} onChange={(e) => setBucket({ ...bucket, liters: e.target.value })} className={inputCls} />
            </Field>
            <Field label="Segundos" htmlFor="bucket-s">
              <input id="bucket-s" inputMode="decimal" value={bucket.seconds} onChange={(e) => setBucket({ ...bucket, seconds: e.target.value })} className={inputCls} />
            </Field>
            <Field label="Retornos" htmlFor="bucket-r">
              <input id="bucket-r" type="number" min="1" step="1" value={bucket.returns} onChange={(e) => setBucket({ ...bucket, returns: e.target.value })} className={inputCls} />
            </Field>
          </div>
          {bucketFlow !== null && (
            <div className="flex items-center justify-between mt-2 text-xs">
              <span className="text-ocean-200">≈ {fmt(bucketFlow, 2)} m³/h</span>
              <button type="button" onClick={() => setMeasured(String(bucketFlow))} className="glass px-3 py-1.5 rounded-lg font-semibold text-ocean-300 hover:text-white">
                Usar este valor
              </button>
            </div>
          )}
        </details>
      </section>

      <ResultCard
        title="Filtração efetiva"
        badge={result.effective ? "vazão medida" : null}
        estimate={result.effective}
        blockedReason={result.effectiveBlockedReason}
        turnovers={result.turnoversPerDay}
      />

      {result.warnings.length > 0 && (
        <div className="glass border border-status-warning/30 p-4 flex flex-col gap-1.5" role="status">
          {result.warnings.map((w) => (
            <p key={w} className="text-xs text-status-warning leading-snug">
              <span aria-hidden>⚠ </span>{w}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

function ResultCard({
  title,
  badge,
  estimate,
  blockedReason,
  turnovers,
  note,
}: {
  title: string;
  badge: string | null;
  estimate: TurnoverEstimate | null;
  blockedReason: string | null;
  turnovers: number;
  note?: string;
}) {
  return (
    <section className="glass p-4 flex flex-col gap-2" aria-live="polite">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-white">{title}</h2>
        {badge && <span className="text-[10px] uppercase tracking-wider text-ocean-400">{badge}</span>}
      </div>
      {estimate ? (
        <>
          <div className="grid grid-cols-3 gap-2">
            <Stat label="Vazão" value={`${fmt(estimate.flowM3h)} m³/h`} />
            <Stat label="1 volta" value={hoursLabel(estimate.turnoverHours)} />
            <Stat label={`Bomba/dia (${fmt(turnovers)}×)`} value={estimate.dailyHours > 24 ? "> 24 h" : hoursLabel(estimate.dailyHours)} />
          </div>
          {note && <p className="text-[11px] text-ocean-400/80 leading-snug">{note}</p>}
        </>
      ) : (
        <p className="text-xs text-ocean-300">
          <span aria-hidden>○ </span>
          {blockedReason}
        </p>
      )}
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-white/5 rounded-xl p-2.5">
      <p className="text-[10px] text-ocean-400">{label}</p>
      <p className="text-sm font-semibold text-white">{value}</p>
    </div>
  );
}
