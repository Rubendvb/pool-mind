import type { CyaEstimate } from "@/lib/chemistry";
import { formatDateTimeBR } from "@/lib/utils/date";

interface Props {
  estimate: CyaEstimate;
  /** Upper limit before recommending non-stabilised chlorine */
  warnMax: number;
  max: number;
}

/**
 * Informative CYA estimate from the application log. Never feeds the dosage math
 * and never blocks: it prompts the user to measure CYA.
 */
export function CyaEstimateCard({ estimate, warnMax, max }: Props) {
  if (estimate.added <= 0) return null;
  const high = estimate.estimated > warnMax;
  const aboveRange = estimate.estimated > max;
  const tone = high
    ? "border-status-danger/30 text-status-danger"
    : aboveRange
      ? "border-status-warning/30 text-status-warning"
      : "border-white/10 text-ocean-200";

  return (
    <div className={`glass border rounded-2xl px-4 py-3 flex flex-col gap-1 ${tone}`}>
      <p className="text-xs font-semibold">
        {high ? "⚠️" : "🧮"} Estabilizante (CYA) estimado: {estimate.baseline === null ? "≥ " : "~"}
        {estimate.estimated.toLocaleString("pt-BR")} ppm
      </p>
      <p className="text-xs text-ocean-300 leading-snug">
        {estimate.baseline !== null && estimate.baselineAt
          ? `Medido ${estimate.baseline} ppm em ${formatDateTimeBR(estimate.baselineAt)} + ~${estimate.added.toLocaleString("pt-BR")} ppm de ${estimate.contributions.length} aplicação(ões) de produto estabilizado.`
          : `~${estimate.added.toLocaleString("pt-BR")} ppm adicionados por ${estimate.contributions.length} aplicação(ões) de produto estabilizado. O CYA nunca foi medido.`}{" "}
        {high
          ? `Acima de ${warnMax} ppm: meça o CYA e prefira cloro não estabilizado.`
          : "Meça o CYA para confirmar."}
      </p>
      <details className="text-[11px] text-ocean-400">
        <summary className="underline cursor-pointer list-none">Premissas da estimativa</summary>
        <ul className="list-disc pl-4 mt-1">
          {estimate.assumptions.map((a) => (
            <li key={a}>{a}</li>
          ))}
          {estimate.skipped > 0 && (
            <li>{estimate.skipped} aplicação(ões) ignorada(s) por unidade incompatível com o produto de referência.</li>
          )}
        </ul>
      </details>
    </div>
  );
}
