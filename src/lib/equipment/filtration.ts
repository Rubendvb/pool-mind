import { TARGET_TURNOVERS_PER_DAY } from "./references";

// ─── Filtration (nominal × effective) ───────────────────────────────────────
// Turnover time = volume ÷ flow. Two flows matter:
// - nominal: the lower of the pump's nominal flow and the filter's rated maximum.
//   The pump's catalogue flow is measured with no head loss, so this is an
//   OPTIMISTIC bound — never presented as the real flow.
// - effective: measured by the user (bucket test at the return or a flow meter).
// No derating factor is invented: without a measurement there is no effective
// turnover (rule "sem dados, sem número").

export interface FiltrationInput {
  volumeLiters: number;
  /** Pump nominal flow (m³/h), from the label/manual */
  pumpFlowM3h: number | null;
  /** Filter rated maximum flow (m³/h), from the label/manual */
  filterMaxFlowM3h: number | null;
  /** Flow measured by the user (m³/h) */
  measuredFlowM3h: number | null;
  turnoversPerDay?: number;
}

export interface TurnoverEstimate {
  flowM3h: number;
  /** Hours for the whole volume to pass through once */
  turnoverHours: number;
  /** Pump hours per day to reach the target turnovers */
  dailyHours: number;
}

export interface FiltrationResult {
  nominal: (TurnoverEstimate & { limitedBy: "pump" | "filter" }) | null;
  effective: TurnoverEstimate | null;
  /** Why the nominal estimate is missing */
  nominalBlockedReason: string | null;
  /** Why the effective estimate is missing */
  effectiveBlockedReason: string | null;
  warnings: string[];
  turnoversPerDay: number;
}

function estimate(volumeLiters: number, flowM3h: number, turnovers: number): TurnoverEstimate {
  const turnoverHours = volumeLiters / 1000 / flowM3h;
  return {
    flowM3h,
    turnoverHours: round1(turnoverHours),
    dailyHours: round1(turnoverHours * turnovers),
  };
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const valid = (n: number | null): n is number => n !== null && Number.isFinite(n) && n > 0;

export function calcFiltration(input: FiltrationInput): FiltrationResult {
  const turnovers = input.turnoversPerDay ?? TARGET_TURNOVERS_PER_DAY;
  const warnings: string[] = [];
  const pump = valid(input.pumpFlowM3h) ? input.pumpFlowM3h : null;
  const filter = valid(input.filterMaxFlowM3h) ? input.filterMaxFlowM3h : null;
  const measured = valid(input.measuredFlowM3h) ? input.measuredFlowM3h : null;

  if (!valid(input.volumeLiters)) {
    const reason = "Volume da piscina não informado";
    return { nominal: null, effective: null, nominalBlockedReason: reason, effectiveBlockedReason: reason, warnings, turnoversPerDay: turnovers };
  }

  let nominal: FiltrationResult["nominal"] = null;
  let nominalBlockedReason: string | null = null;
  if (pump === null && filter === null) {
    nominalBlockedReason = "Informe a vazão nominal da bomba ou a vazão máxima do filtro";
  } else {
    const limitedBy = pump === null || (filter !== null && filter < pump) ? "filter" : "pump";
    const flow = limitedBy === "pump" ? pump! : filter!;
    nominal = { ...estimate(input.volumeLiters, flow, turnovers), limitedBy };
    if (pump === null) warnings.push("Sem a vazão da bomba: a estimativa usa só o limite do filtro.");
  }

  if (pump !== null && filter !== null && pump > filter) {
    warnings.push(
      "A vazão nominal da bomba é maior que a vazão máxima do filtro: o excesso pode reduzir a eficiência da filtração e danificar o leito filtrante. Confira o dimensionamento com o fabricante."
    );
  }

  const effective = measured !== null ? estimate(input.volumeLiters, measured, turnovers) : null;
  const effectiveBlockedReason =
    measured === null ? "Meça a vazão real (teste do balde no retorno ou medidor de vazão) para obter a filtração efetiva" : null;

  if (measured !== null && filter !== null && measured > filter) {
    warnings.push("A vazão medida é maior que a vazão máxima do filtro.");
  }
  const reference = nominal?.flowM3h ?? null;
  if (measured !== null && reference !== null && measured > reference * 1.05) {
    warnings.push("A vazão medida é maior que a nominal: confira a medição e os dados do equipamento.");
  }
  const daily = (effective ?? nominal)?.dailyHours ?? null;
  if (daily !== null && daily > 24) {
    warnings.push(
      `Mesmo com a bomba ligada 24 h a água não completa ${turnovers === 1 ? "uma volta" : `${turnovers} voltas`} por dia: o conjunto parece subdimensionado para o volume.`
    );
  }

  return { nominal, effective, nominalBlockedReason, effectiveBlockedReason, warnings, turnoversPerDay: turnovers };
}

/**
 * Bucket test: liters collected at ONE return in `seconds`, times the number of
 * returns (assumes they deliver about the same flow) → total m³/h.
 */
export function flowFromBucketTest(liters: number, seconds: number, returns = 1): number | null {
  if (!valid(liters) || !valid(seconds) || !Number.isInteger(returns) || returns < 1) return null;
  return Math.round((liters / seconds) * 3.6 * returns * 100) / 100;
}
