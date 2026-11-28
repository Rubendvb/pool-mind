import type { LinearItem } from "./catalog";

// ─── Safety helpers ─────────────────────────────────────────────────────────
// These never block a recommendation (the spec forbids a universal CYA cut-off);
// they add warnings and suggest safer alternatives.

/**
 * Percentage of water to replace to bring a non-degrading parameter (CYA, TDS…)
 * from `current` down to `target`, assuming make-up water contains none of it.
 */
export function partialDrainPercent(current: number, target: number): number {
  if (current <= 0 || target >= current) return 0;
  return Math.ceil((1 - target / current) * 100);
}

/** Warnings for stabilised chlorine (trichlor/dichlor) adding CYA to the water. */
export function stabilizerWarnings(
  item: Pick<LinearItem, "stabilized">,
  cyaAdded: number,
  cyaNow: number | null | undefined,
  warnLimit: number
): string[] {
  if (!item.stabilized || cyaAdded <= 0) return [];
  const added = Math.round(cyaAdded * 10) / 10;

  if (cyaNow === null || cyaNow === undefined) {
    return [
      `Produto estabilizado: adiciona ~${added} ppm de estabilizante (CYA) a cada aplicação. Meça o CYA para evitar acúmulo.`,
    ];
  }

  const after = Math.round((cyaNow + cyaAdded) * 10) / 10;
  if (after > warnLimit) {
    return [
      `O estabilizante (CYA) ficaria em ~${after} ppm, acima de ${warnLimit} ppm. Prefira cloro não estabilizado (hipoclorito de cálcio ou cloro líquido).`,
    ];
  }
  return [`Adiciona ~${added} ppm de estabilizante (CYA): fica em ~${after} ppm.`];
}

/** Shown on every recommendation list (UI) */
export const GENERAL_SAFETY =
  "Aplique um produto por vez, nunca misture produtos e respeite o intervalo entre etapas.";
