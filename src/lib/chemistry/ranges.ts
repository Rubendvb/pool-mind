import type { PoolType } from "@/types";

// ─── Reference ranges (referência — validar) ───────────────────────────────
// Typical values from pool-care technical literature. They vary by lining and,
// for free chlorine, by the stabiliser (CYA) level. Each range carries its source
// and version so recommendations can be traced back.

export const RANGES_VERSION = "2026.12-ref";
export const RANGES_SOURCE = "Referência de literatura técnica de tratamento de piscinas — validar";

export interface Range {
  min: number;
  max: number;
}

export interface ResolvedRanges {
  ph: Range;
  alkalinity: Range;
  chlorine: Range;
  /** Combined chlorine: ok ≤ okMax, warning ≤ warnMax, danger above */
  combinedChlorine: { okMax: number; warnMax: number };
  hardness: Range;
  /** CYA: ok within range, warning up to warnMax, danger above */
  cya: Range & { warnMax: number };
  /** Langelier index: balanced within [min, max], corrosive below, scaling above */
  lsi: Range;
  /** Targets used when correcting (middle of the range unless noted) */
  targets: { ph: number; alkalinity: number };
  version: string;
  source: string;
}

/**
 * Free-chlorine minimum as a fraction of CYA. Stabiliser binds chlorine, so the
 * effective (unbound) chlorine falls as CYA rises — 7.5% of CYA is a commonly cited
 * minimum for stabilised pools (referência — validar).
 */
export const FC_MIN_FRACTION_OF_CYA = 0.075;

export function resolveRanges({
  poolType,
  cya,
}: { poolType?: PoolType; cya?: number | null } = {}): ResolvedRanges {
  const fcMin =
    cya !== null && cya !== undefined && cya > 0
      ? Math.max(1, Math.round(cya * FC_MIN_FRACTION_OF_CYA * 10) / 10)
      : 1;
  const fcMax = Math.max(3, fcMin + 2);

  // Vinyl and fibreglass don't need as much calcium as masonry (plaster/tile grout)
  const hardness = poolType === "vinil" || poolType === "fibra" ? { min: 150, max: 250 } : { min: 200, max: 400 };

  return {
    ph: { min: 7.2, max: 7.6 },
    alkalinity: { min: 80, max: 120 },
    chlorine: { min: fcMin, max: fcMax },
    combinedChlorine: { okMax: 0.2, warnMax: 0.5 },
    hardness,
    cya: { min: 30, max: 50, warnMax: 80 },
    lsi: { min: -0.3, max: 0.3 },
    targets: { ph: 7.4, alkalinity: 100 },
    version: RANGES_VERSION,
    source: RANGES_SOURCE,
  };
}
