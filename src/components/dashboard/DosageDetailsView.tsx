import type { DosageDetails, DosageSource } from "@/types";

const SOURCE_LABEL: Record<DosageSource, string> = {
  manufacturer_rule: "Regra do fabricante (cadastrada por você)",
  product_formula: "Fórmula do produto (cadastrada por você)",
  catalog: "Produto de referência — fórmula exata",
  concentration: "Concentração do produto",
  reference_default: "Produto de referência padrão",
};

const fmt = (v: string | number) =>
  typeof v === "number" ? v.toLocaleString("pt-BR", { maximumFractionDigits: 4 }) : v;

/** Always-visible warnings for a recommendation (safety info never hides behind a toggle). */
export function DosageWarnings({ details }: { details?: DosageDetails }) {
  if (!details?.warnings.length) return null;
  return (
    <ul className="flex flex-col gap-1 mt-1">
      {details.warnings.map((w) => (
        <li key={w} className="text-xs text-status-warning leading-snug">
          ⚠️ {w}
        </li>
      ))}
    </ul>
  );
}

/** Collapsible "Ver cálculo" block: formula, inputs, assumptions, PPE, instructions. */
export function DosageDetailsView({ details }: { details?: DosageDetails }) {
  if (!details) return null;
  return (
    <details className="mt-1 group">
      <summary className="text-xs text-ocean-400 underline cursor-pointer select-none list-none">
        <span className="group-open:hidden">Ver cálculo</span>
        <span className="hidden group-open:inline">Ocultar cálculo</span>
      </summary>
      <div className="mt-2 flex flex-col gap-2 text-xs text-ocean-300 bg-white/5 rounded-lg p-3">
        <p>
          <span className="text-ocean-400">Fonte:</span> {SOURCE_LABEL[details.source]}
        </p>
        <p className="font-mono text-[11px] text-white/80 break-words">{details.formula}</p>

        <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5">
          {Object.entries(details.inputs).map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-ocean-400">{k}</dt>
              <dd className="text-right text-white/80">{fmt(v)}</dd>
            </div>
          ))}
        </dl>

        {details.sideEffects && details.sideEffects.length > 0 && (
          <div>
            <p className="text-ocean-400">Efeitos em outros parâmetros:</p>
            <ul className="list-disc pl-4">
              {details.sideEffects.map((e) => (
                <li key={e.parameter}>
                  {e.parameter}: {e.delta > 0 ? "+" : ""}
                  {fmt(e.delta)} {e.unit}
                </li>
              ))}
            </ul>
          </div>
        )}

        {details.uncertainty && (
          <p>
            <span className="text-ocean-400">Incerteza:</span> {details.uncertainty}
          </p>
        )}

        {details.assumptions.length > 0 && (
          <div>
            <p className="text-ocean-400">Premissas:</p>
            <ul className="list-disc pl-4">
              {details.assumptions.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          </div>
        )}

        {details.ppe && details.ppe.length > 0 && (
          <p>
            <span className="text-ocean-400">🧤 Proteção:</span> {details.ppe.join(", ")}
          </p>
        )}
        {details.instructions && (
          <p>
            <span className="text-ocean-400">Como aplicar:</span> {details.instructions}
          </p>
        )}
        {details.retestAfterHours !== undefined && (
          <p>
            <span className="text-ocean-400">Meça de novo após:</span> ~{details.retestAfterHours} h com a bomba ligada
          </p>
        )}

        <p className="text-[10px] text-ocean-400/60">
          Motor {details.engineVersion} · faixas {details.rangesVersion} · valores de referência a validar
        </p>
      </div>
    </details>
  );
}
