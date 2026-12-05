import { carbonateAlkalinityPpm } from "./carbonate";
import { ENGINE_VERSION } from "./constants";
import { resolveRanges } from "./ranges";

// ─── Langelier Saturation Index (referência — validar) ─────────────────────
//
// Tells whether the water tends to dissolve calcium carbonate (corrosive: etches
// grout and plaster, attacks metal) or to deposit it (scaling: crust, cloudiness).
// Information only: it never produces an amount nor feeds a dose.
//
// LSI = pH − pHs, with the simplified saturation pH (Langelier, 1936; form used in
// water-treatment literature after Carrier, 1965):
//   pHs = (9.3 + A + B) − (C + D)
//   A = (log10(TDS) − 1) / 10                 TDS in mg/L
//   B = −13.12 · log10(T + 273) + 34.55       T = water temperature, °C
//   C = log10(Ca hardness) − 0.4              ppm CaCO3
//   D = log10(carbonate alkalinity)           ppm CaCO3
//
// Pools: alkalinity is carbonate alkalinity (TA minus the cyanurate share,
// carbonate.ts — the same split the pH dose uses), so CYA lowers the index.
// TDS isn't measured: TYPICAL_TDS is assumed. From 500 to 3000 mg/L, A moves by
// ~0.08, so the assumption shifts the index by less than a tenth.

/** Assumed total dissolved solids, mg/L (no field for it) */
export const TYPICAL_TDS = 1000;

export type LsiStatus = "corrosive" | "balanced" | "scaling";
export type LsiMissing = "hardness" | "temperature";

export interface LsiDetails {
  formula: string;
  inputs: Record<string, string | number>;
  assumptions: string[];
  uncertainty: string;
  rangesVersion: string;
  engineVersion: string;
}

export type LsiResult =
  | { ok: true; value: number; status: LsiStatus; range: { min: number; max: number }; details: LsiDetails }
  /** Missing inputs: the index isn't shown as a number, never guessed */
  | { ok: false; missing: LsiMissing[]; reason?: "LOW_CARBONATE_ALKALINITY" | "INVALID_INPUT" };

interface LsiInput {
  ph: number;
  alkalinity: number;
  /** Calcium hardness, ppm CaCO3 */
  hardness: number | null;
  /** Water temperature, °C (never the weather's air temperature) */
  temperature?: number | null;
  cya?: number | null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Band of an (already rounded) index: the limits themselves count as balanced */
export function lsiStatus(value: number): LsiStatus {
  const { lsi } = resolveRanges();
  return value < lsi.min ? "corrosive" : value > lsi.max ? "scaling" : "balanced";
}

export function calcLsi(m: LsiInput): LsiResult {
  const missing: LsiMissing[] = [];
  if (m.hardness === null || m.hardness === undefined || m.hardness <= 0) missing.push("hardness");
  if (m.temperature === null || m.temperature === undefined) missing.push("temperature");
  if (missing.length) return { ok: false, missing };

  const hardness = m.hardness!;
  const temperature = m.temperature!;
  const cya = m.cya ?? 0;
  if (![m.ph, m.alkalinity, hardness, temperature, cya].every(Number.isFinite) || m.ph <= 0 || m.ph >= 14 || temperature <= -5 || temperature >= 100) {
    return { ok: false, missing: [], reason: "INVALID_INPUT" };
  }

  const carbonateAlk = carbonateAlkalinityPpm(m.alkalinity, cya, m.ph);
  if (carbonateAlk <= 0) return { ok: false, missing: [], reason: "LOW_CARBONATE_ALKALINITY" };

  const A = (Math.log10(TYPICAL_TDS) - 1) / 10;
  const B = -13.12 * Math.log10(temperature + 273) + 34.55;
  const C = Math.log10(hardness) - 0.4;
  const D = Math.log10(carbonateAlk);
  const pHs = 9.3 + A + B - (C + D);
  const value = round2(m.ph - pHs);

  const ranges = resolveRanges();
  const status = lsiStatus(value);

  const assumptions = [
    `Sólidos dissolvidos (TDS) de ${TYPICAL_TDS} mg/L: o app não mede TDS (entre 500 e 3000 mg/L o índice muda menos de 0,1).`,
    "A dureza informada é a dureza cálcica (CaCO₃).",
    m.cya === null || m.cya === undefined
      ? "Sem CYA medido: toda a alcalinidade foi considerada carbonato. Com estabilizante na água, o índice real é menor."
      : `Alcalinidade de carbonato = alcalinidade total − parte do CYA no pH medido (${round2(m.alkalinity - carbonateAlk)} ppm).`,
    `Faixa de equilíbrio de ${ranges.lsi.min} a +${ranges.lsi.max} (referência — validar).`,
  ];

  return {
    ok: true,
    value,
    status,
    range: ranges.lsi,
    details: {
      formula: "ISL = pH − pHs; pHs = (9,3 + A + B) − (C + D) (Langelier, forma simplificada)",
      inputs: {
        pH: m.ph,
        "Temperatura da água (°C)": temperature,
        "Dureza cálcica (ppm)": hardness,
        "Alcalinidade total (ppm)": m.alkalinity,
        "Alcalinidade de carbonato (ppm)": round2(carbonateAlk),
        "CYA (ppm)": m.cya ?? "não medido",
        pHs: round2(pHs),
      },
      assumptions,
      uncertainty: "Fita e kits têm precisão de ±0,2 no pH, o que já muda o índice em ±0,2.",
      rangesVersion: ranges.version,
      engineVersion: ENGINE_VERSION,
    },
  };
}
