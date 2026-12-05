import { CACO3_EQ_WEIGHT, MOLAR_MASS, PK1_CARBONIC, PK2_CARBONIC, PKA_CYA, PKW } from "./constants";

// ─── Carbonate equilibrium model for pH dosing (referência — validar) ──────
//
// Why not a linear rule: the amount of acid/base needed to move pH depends on the
// water's buffer capacity, which comes mostly from carbonate alkalinity (and partly
// from cyanurate when stabiliser is present).
//
// Model: closed system (no CO2 exchange during dosing), 25 °C, activity ≈ concentration.
//   a(pH)  = α1 + 2·α2 — carbonate alkalinity per mol of dissolved inorganic carbon (DIC)
//   AlkC   = DIC·a(pH) + [OH⁻] − [H⁺]                       (mol/L)
//   AlkCYA = CYA_mol·f(pH), f = fraction ionised (H2Cy⁻)    (mol/L)
//
// Strong acid (HCl, NaHSO4): consumes alkalinity, DIC unchanged.
//   acid = [AlkC(pH) − AlkC(target)] + [AlkCYA(pH) − AlkCYA(target)]
// Soda ash (Na2CO3), x mol/L: adds 2x alkalinity and x DIC.
//   AlkC + AlkCYA + 2x = (DIC + x)·a(target) + [OH⁻]t − [H⁺]t + AlkCYA(target)
//
// Limitations (stated to the user): aeration later raises pH by releasing CO2;
// temperature and dissolved salts shift the constants; borates are ignored.

const K1 = 10 ** -PK1_CARBONIC;
const K2 = 10 ** -PK2_CARBONIC;
const KW = 10 ** -PKW;
const KA_CYA = 10 ** -PKA_CYA;

/** α1 + 2α2 */
function carbonateFactor(pH: number): number {
  const h = 10 ** -pH;
  const alpha1 = 1 / (1 + h / K1 + K2 / h);
  const alpha2 = (alpha1 * K2) / h;
  return alpha1 + 2 * alpha2;
}

/** [OH⁻] − [H⁺], mol/L */
function waterAlkalinity(pH: number): number {
  const h = 10 ** -pH;
  return KW / h - h;
}

/** Cyanurate alkalinity, mol/L (eq/L) */
function cyanurateAlkalinity(cyaPpm: number, pH: number): number {
  const cyaMol = cyaPpm / 1000 / MOLAR_MASS.CYA;
  const h = 10 ** -pH;
  return cyaMol * (KA_CYA / (KA_CYA + h));
}

export interface CarbonateResult {
  /** mmol per litre of acid (as H⁺) or of Na2CO3 */
  mmolPerL: number;
  /** Total alkalinity after dosing, ppm CaCO3 */
  taAfter: number;
}

export type CarbonateError = { error: "LOW_ALKALINITY" | "INVALID_INPUT" };

function state(pH: number, taPpm: number, cyaPpm: number) {
  const totalAlk = taPpm / 1000 / CACO3_EQ_WEIGHT; // eq/L
  const cyaAlk = cyanurateAlkalinity(cyaPpm, pH);
  const alkC = totalAlk - cyaAlk;
  const dic = (alkC - waterAlkalinity(pH)) / carbonateFactor(pH);
  return { totalAlk, cyaAlk, alkC, dic };
}

function validate(pH: number, target: number, taPpm: number, cyaPpm: number): CarbonateError | null {
  const ok = [pH, target, taPpm, cyaPpm].every(Number.isFinite);
  if (!ok || pH <= 0 || pH >= 14 || target <= 0 || target >= 14 || taPpm < 0 || cyaPpm < 0) {
    return { error: "INVALID_INPUT" };
  }
  return null;
}

/** Strong acid needed to lower pH from `pH` to `target` (target < pH). */
export function acidDemand(
  pH: number,
  target: number,
  taPpm: number,
  cyaPpm = 0
): CarbonateResult | CarbonateError {
  const invalid = validate(pH, target, taPpm, cyaPpm);
  if (invalid) return invalid;
  if (target >= pH) return { mmolPerL: 0, taAfter: taPpm };

  const s = state(pH, taPpm, cyaPpm);
  if (s.dic <= 0) return { error: "LOW_ALKALINITY" };

  const alkCTarget = s.dic * carbonateFactor(target) + waterAlkalinity(target);
  const acid = s.alkC - alkCTarget + (s.cyaAlk - cyanurateAlkalinity(cyaPpm, target));

  return {
    mmolPerL: acid * 1000,
    taAfter: Math.max(0, taPpm - acid * 1000 * CACO3_EQ_WEIGHT),
  };
}

/** Soda ash (Na2CO3) needed to raise pH from `pH` to `target` (target > pH). */
export function sodaAshDemand(
  pH: number,
  target: number,
  taPpm: number,
  cyaPpm = 0
): CarbonateResult | CarbonateError {
  const invalid = validate(pH, target, taPpm, cyaPpm);
  if (invalid) return invalid;
  if (target <= pH) return { mmolPerL: 0, taAfter: taPpm };

  const s = state(pH, taPpm, cyaPpm);
  if (s.dic <= 0) return { error: "LOW_ALKALINITY" };

  const aT = carbonateFactor(target);
  const x =
    (s.dic * aT + waterAlkalinity(target) + cyanurateAlkalinity(cyaPpm, target) - s.alkC - s.cyaAlk) /
    (2 - aT);

  return {
    mmolPerL: x * 1000,
    taAfter: taPpm + 2 * x * 1000 * CACO3_EQ_WEIGHT,
  };
}

/**
 * Carbonate alkalinity (ppm CaCO3): total alkalinity minus the cyanurate share at
 * this pH — the same split the pH dose uses. Can be ≤ 0 when CYA is high and TA low.
 */
export function carbonateAlkalinityPpm(taPpm: number, cyaPpm: number, pH: number): number {
  return taPpm - cyanurateAlkalinity(cyaPpm, pH) * 1000 * CACO3_EQ_WEIGHT;
}

export function isCarbonateError(r: CarbonateResult | CarbonateError): r is CarbonateError {
  return "error" in r;
}
