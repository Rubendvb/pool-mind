// ─── Chemistry engine constants ─────────────────────────────────────────────
// Every factor below is derived from molar masses (IUPAC standard atomic weights).
// ppm ≡ mg/L, so "g per m³ per ppm" is numerically "mg/L of compound per ppm".

export const ENGINE_VERSION = "2.0.0";

/** Molar masses, g/mol */
export const MOLAR_MASS = {
  CaCO3: 100.09,
  NaHCO3: 84.01,
  Na2CO3: 105.99,
  HCl: 36.46,
  NaHSO4: 120.06,
  CaCl2: 110.98,
  CaCl2_2H2O: 147.01,
  Cl2: 70.9,
  CYA: 129.07, // ácido cianúrico C3H3N3O3
} as const;

/** Equivalent weight of CaCO3 (alkalinity and hardness are expressed "as CaCO3") */
export const CACO3_EQ_WEIGHT = MOLAR_MASS.CaCO3 / 2; // 50.045 g/eq

// g of pure compound per m³ to raise the target parameter by 1 ppm:

/** NaHCO3 → total alkalinity: 84.01 g/eq ÷ 50.045 g/eq = 1.679 */
export const NAHCO3_PER_PPM_TA = MOLAR_MASS.NaHCO3 / CACO3_EQ_WEIGHT;

/** Na2CO3 → total alkalinity: (105.99 ÷ 2 eq) ÷ 50.045 = 1.059 */
export const NA2CO3_PER_PPM_TA = MOLAR_MASS.Na2CO3 / 2 / CACO3_EQ_WEIGHT;

/** CaCl2 (anidro) → calcium hardness: 110.98 ÷ 100.09 = 1.109 */
export const CACL2_PER_PPM_CH = MOLAR_MASS.CaCl2 / MOLAR_MASS.CaCO3;

/** CaCl2·2H2O → calcium hardness: 147.01 ÷ 100.09 = 1.469 */
export const CACL2_2H2O_PER_PPM_CH = MOLAR_MASS.CaCl2_2H2O / MOLAR_MASS.CaCO3;

/** Available chlorine: 1 ppm in 1 m³ = 1 g of available chlorine (as Cl2) */
export const AVAILABLE_CL_PER_PPM = 1;

/** Cyanuric acid: 1 ppm in 1 m³ = 1 g of pure acid */
export const CYA_PER_PPM = 1;

// Side effects of stabilised / calcium chlorine (per 1 ppm of free chlorine added):

/** Trichlor: 1 mol → 3 HOCl (3 × 70.9 g as Cl2) + 1 CYA (129.07 g) → 0.607 */
export const TRICHLOR_CYA_PER_PPM_CL = MOLAR_MASS.CYA / (3 * MOLAR_MASS.Cl2);

/** Dichlor: 1 mol → 2 HOCl (2 × 70.9) + 1 CYA → 0.910 */
export const DICHLOR_CYA_PER_PPM_CL = MOLAR_MASS.CYA / (2 * MOLAR_MASS.Cl2);

/** Ca(OCl)2: 1 mol → 2 HOCl (2 × 70.9) + 1 Ca²⁺ (100.09 as CaCO3) → 0.706 */
export const CALHYPO_CH_PER_PPM_CL = MOLAR_MASS.CaCO3 / (2 * MOLAR_MASS.Cl2);

// ─── Carbonate system (referência — validar) ───────────────────────────────
// Thermodynamic constants at 25 °C, ionic strength ≈ 0. Pool water (TDS, temperature)
// shifts these slightly — results carry a stated uncertainty.
export const PK1_CARBONIC = 6.35;
export const PK2_CARBONIC = 10.33;
export const PKW = 14.0;
/** Cyanuric acid first dissociation (H3Cy ⇌ H2Cy⁻) */
export const PKA_CYA = 6.88;
