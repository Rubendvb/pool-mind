// ─── Hydraulics reference values (referência — validar) ─────────────────────
// Typical values from filter/pump manufacturers' manuals. They vary by model:
// the manual of the user's own equipment always wins. Each value is versioned
// so a displayed recommendation can be traced back (like chemistry/ranges.ts).

export const EQUIPMENT_REFS_VERSION = "2026.11-ref";
export const EQUIPMENT_REFS_SOURCE =
  "Referência de manuais de fabricantes de filtros e bombas — validar com o manual do seu equipamento";

/**
 * Rise above the clean-filter pressure that calls for a backwash/cleaning
 * (kgf/cm²). Manuals usually say 0,3–0,5 kgf/cm² or "faixa amarela/vermelha".
 */
export const BACKWASH_PRESSURE_RISE_KGF = 0.5;

/**
 * Drop below the clean-filter pressure that suggests a restriction BEFORE the
 * filter (clogged pump basket/skimmer, low water level, air in the suction).
 */
export const LOW_PRESSURE_DROP_KGF = 0.3;

/** How many times the whole volume should pass through the filter per day. */
export const TARGET_TURNOVERS_PER_DAY = 1;

// ─── Pressure units ─────────────────────────────────────────────────────────
// Stored canonically in kgf/cm². 1 bar = 1,019716 kgf/cm²; 1 psi = 0,070307 kgf/cm².
export const PRESSURE_UNITS = ["kgf", "bar", "psi"] as const;
export type PressureUnit = (typeof PRESSURE_UNITS)[number];

const TO_KGF: Record<PressureUnit, number> = {
  kgf: 1,
  bar: 1.019716,
  psi: 0.070307,
};

export function toKgf(value: number, unit: PressureUnit): number {
  return Math.round(value * TO_KGF[unit] * 100) / 100;
}

export function formatKgf(value: number): string {
  return `${value.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} kgf/cm²`;
}
