import { BACKWASH_PRESSURE_RISE_KGF, LOW_PRESSURE_DROP_KGF } from "./references";

// ─── Filter pressure ────────────────────────────────────────────────────────
// Compares the latest manometer reading with the clean-filter pressure (taken
// right after a backwash/cleaning). Without a baseline there is no alert: the
// absolute pressure means nothing across different installations.

export type PressureStatusKind = "no_reading" | "no_baseline" | "ok" | "backwash" | "low" | "cleaned";

export interface PressureStatus {
  kind: PressureStatusKind;
  /** latest − baseline (kgf/cm²), when both exist */
  delta: number | null;
  latest: number | null;
  baseline: number | null;
  /** Pressure at which a backwash/cleaning is due */
  backwashAt: number | null;
}

/** Maintenance kinds that clean the filter (reset the pressure) */
export const FILTER_CLEANING_KINDS = ["backwash", "cartridge_clean", "media_change"] as const;

export interface PressureStatusOptions {
  /** When the latest reading was taken (ISO) */
  latestAt?: string | null;
  /** Latest backwash/cleaning/media change (ISO): a reading older than this is stale */
  lastCleaningAt?: string | null;
  rise?: number;
  drop?: number;
}

export function pressureStatus(
  latest: number | null,
  baseline: number | null,
  { latestAt = null, lastCleaningAt = null, rise = BACKWASH_PRESSURE_RISE_KGF, drop = LOW_PRESSURE_DROP_KGF }: PressureStatusOptions = {}
): PressureStatus {
  const backwashAt = baseline !== null ? round2(baseline + rise) : null;
  // Cleaned after the latest reading: that reading no longer describes the filter
  if (lastCleaningAt && (latest === null || (latestAt && new Date(lastCleaningAt) > new Date(latestAt)))) {
    return { kind: "cleaned", delta: null, latest: null, baseline, backwashAt };
  }
  if (latest === null) return { kind: "no_reading", delta: null, latest, baseline, backwashAt };
  if (baseline === null) return { kind: "no_baseline", delta: null, latest, baseline, backwashAt };
  const delta = round2(latest - baseline);
  // Small epsilon: 0.5 typed as 0.5 must trigger at exactly +0.5
  const kind: PressureStatusKind = delta >= rise - 1e-9 ? "backwash" : delta <= -drop + 1e-9 ? "low" : "ok";
  return { kind, delta, latest, baseline, backwashAt };
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export const PRESSURE_STATUS_TEXT: Record<PressureStatusKind, { icon: string; label: string; hint: string }> = {
  no_reading: {
    icon: "○",
    label: "Sem leitura",
    hint: "Registre a pressão do manômetro com a bomba ligada em Filtrar.",
  },
  no_baseline: {
    icon: "?",
    label: "Sem referência",
    hint: "Informe a pressão do filtro limpo (logo após uma retrolavagem) no cadastro do filtro para receber alertas.",
  },
  ok: {
    icon: "✓",
    label: "Pressão normal",
    hint: "Pressão dentro da faixa de filtro limpo.",
  },
  backwash: {
    icon: "⚠",
    label: "Retrolavar / limpar",
    hint: "A pressão subiu em relação ao filtro limpo: faça a retrolavagem (ou limpe o cartucho) e registre a manutenção.",
  },
  cleaned: {
    icon: "✓",
    label: "Limpo — registre a nova pressão",
    hint: "Houve uma limpeza depois da última leitura. Registre a pressão agora, com a bomba em Filtrar: logo após a limpeza ela vale como pressão de filtro limpo.",
  },
  low: {
    icon: "⚠",
    label: "Pressão baixa",
    hint: "Abaixo da pressão de filtro limpo: verifique o cesto do pré-filtro e o skimmer, o nível da água e entrada de ar na sucção.",
  },
};
