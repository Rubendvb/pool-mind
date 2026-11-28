import type { ChemicalParameter, Measurement, ParameterStatus, PoolType } from "@/types";
import { resolveRanges } from "./ranges";

export function getStatus(value: number, min: number, max: number): ParameterStatus {
  if (value >= min && value <= max) return "ok";
  const range = max - min;
  const tolerance = range * 0.25;
  if (value >= min - tolerance && value <= max + tolerance) return "warning";
  return "danger";
}

/** The four core parameters — only these drive the "dados incompletos" notice */
const CORE_KEYS = new Set(["ph", "chlorine", "alkalinity", "hardness"]);

export function combinedChlorine(m: Measurement): number | null {
  if (m.total_chlorine === null || m.total_chlorine === undefined) return null;
  return Math.max(0, Math.round((m.total_chlorine - m.chlorine) * 100) / 100);
}

export function buildParameters(
  m: Measurement,
  ctx: { poolType?: PoolType } = {}
): ChemicalParameter[] {
  const r = resolveRanges({ poolType: ctx.poolType, cya: m.cya });

  const params: ChemicalParameter[] = [
    {
      key: "ph",
      label: "pH",
      value: m.ph,
      unit: "",
      ideal: r.ph,
      status: getStatus(m.ph, r.ph.min, r.ph.max),
    },
    {
      key: "chlorine",
      label: "Cloro Livre",
      value: m.chlorine,
      unit: "mg/L",
      ideal: r.chlorine,
      status: getStatus(m.chlorine, r.chlorine.min, r.chlorine.max),
    },
    {
      key: "alkalinity",
      label: "Alcalinidade",
      value: m.alkalinity,
      unit: "ppm",
      ideal: r.alkalinity,
      status: getStatus(m.alkalinity, r.alkalinity.min, r.alkalinity.max),
    },
    {
      key: "hardness",
      label: "Dureza",
      value: m.hardness,
      unit: "mg/L",
      ideal: r.hardness,
      // Treat 0 as unknown — a reading of 0 hardness is not physically plausible
      // and almost certainly means "not measured".
      status:
        m.hardness !== null && m.hardness > 0
          ? getStatus(m.hardness, r.hardness.min, r.hardness.max)
          : "unknown",
    },
  ];

  // Optional parameters appear only when measured
  const cc = combinedChlorine(m);
  if (cc !== null) {
    params.push({
      key: "combined_chlorine",
      label: "Cloro Combinado",
      value: cc,
      unit: "mg/L",
      ideal: { min: 0, max: r.combinedChlorine.okMax },
      status: cc <= r.combinedChlorine.okMax ? "ok" : cc <= r.combinedChlorine.warnMax ? "warning" : "danger",
    });
  }

  if (m.cya !== null && m.cya !== undefined) {
    params.push({
      key: "cya",
      label: "Estabilizante (CYA)",
      value: m.cya,
      unit: "ppm",
      ideal: { min: r.cya.min, max: r.cya.max },
      status:
        m.cya >= r.cya.min && m.cya <= r.cya.max ? "ok" : m.cya <= r.cya.warnMax ? "warning" : "danger",
    });
  }

  if (m.temperature !== null && m.temperature !== undefined) {
    params.push({
      key: "temperature",
      label: "Temperatura",
      value: m.temperature,
      unit: "°C",
      ideal: { min: 0, max: 0 },
      status: "unknown",
      informational: true,
    });
  }

  return params;
}

// True when at least one core parameter was not measured — the overall status then
// reflects only the parameters that were, and the UI should say so.
export function isIncomplete(params: ChemicalParameter[]): boolean {
  return params.some((p) => CORE_KEYS.has(p.key) && p.status === "unknown");
}

export function overallStatus(params: ChemicalParameter[]): ParameterStatus {
  const relevant = params.filter((p) => !p.informational);
  if (relevant.some((p) => p.status === "danger")) return "danger";
  if (relevant.some((p) => p.status === "warning")) return "warning";
  return "ok";
}
