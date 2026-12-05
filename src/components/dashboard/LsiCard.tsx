import type { LsiMissing, LsiResult, LsiStatus } from "@/lib/chemistry";

const STATUS: Record<LsiStatus, { label: string; text: string; tone: string; icon: string }> = {
  corrosive: {
    label: "tende a corroer",
    text: "A água dissolve cálcio: com o tempo ataca rejunte, reboco e partes metálicas.",
    tone: "border-status-warning/30 text-status-warning",
    icon: "⚠️",
  },
  balanced: {
    label: "equilibrada",
    text: "A água não corrói nem incrusta.",
    tone: "border-white/10 text-status-ok",
    icon: "⚖️",
  },
  scaling: {
    label: "tende a incrustar",
    text: "A água deposita cálcio: crostas brancas nas bordas e no filtro, e água turva.",
    tone: "border-status-warning/30 text-status-warning",
    icon: "⚠️",
  },
};

const MISSING_LABEL: Record<LsiMissing, string> = {
  hardness: "dureza cálcica",
  temperature: "temperatura da água",
};

const fmt = (n: number) => (n > 0 ? "+" : "") + n.toLocaleString("pt-BR", { minimumFractionDigits: 2 });

/**
 * Langelier index of the latest measurement. Information only: no amount, the
 * corrections themselves go through the recommendations and the plan.
 */
export function LsiCard({ result }: { result: LsiResult }) {
  if (!result.ok) {
    const text = result.missing.length
      ? `Para calcular, meça também ${result.missing.map((k) => MISSING_LABEL[k]).join(" e ")} na próxima medição.`
      : result.reason === "LOW_CARBONATE_ALKALINITY"
        ? "Com essa alcalinidade e esse CYA, quase não sobra alcalinidade de carbonato: corrija a alcalinidade antes."
        : "Os valores da última medição não permitem o cálculo.";
    return (
      <div className="glass border border-white/10 rounded-2xl px-4 py-3">
        <p className="text-xs font-semibold text-ocean-200">⚖️ Equilíbrio da água (índice de Langelier)</p>
        <p className="text-xs text-ocean-400 mt-1 leading-snug">{text}</p>
      </div>
    );
  }

  const s = STATUS[result.status];
  const { details } = result;
  return (
    <div className={`glass border rounded-2xl px-4 py-3 flex flex-col gap-1 ${s.tone}`}>
      <p className="text-xs font-semibold">
        <span aria-hidden>{s.icon} </span>Equilíbrio da água: {s.label} (índice {fmt(result.value)})
      </p>
      <p className="text-xs text-ocean-300 leading-snug">
        {s.text} Faixa de equilíbrio: {fmt(result.range.min)} a {fmt(result.range.max)}.
        {result.status !== "balanced" && " Ajustar pH, alcalinidade e dureza para as faixas ideais aproxima o índice de zero."}
      </p>
      <details className="text-[11px] text-ocean-400">
        <summary className="underline cursor-pointer list-none">Ver cálculo</summary>
        <p className="mt-1">{details.formula}</p>
        <ul className="mt-1">
          {Object.entries(details.inputs).map(([k, v]) => (
            <li key={k}>
              {k}: <span className="text-ocean-200">{typeof v === "number" ? v.toLocaleString("pt-BR") : v}</span>
            </li>
          ))}
        </ul>
        <ul className="list-disc pl-4 mt-1">
          {details.assumptions.map((a) => (
            <li key={a}>{a}</li>
          ))}
          <li>{details.uncertainty}</li>
        </ul>
        <p className="mt-1 text-ocean-400/60">
          Faixas {details.rangesVersion} · motor {details.engineVersion}
        </p>
      </details>
    </div>
  );
}
