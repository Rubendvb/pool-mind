import { convertQuantity } from "@/lib/finance";
import { getCatalogItem } from "./catalog";

// ─── Stabiliser (CYA) tracking ──────────────────────────────────────────────
// Cyanuric acid does not degrade: every application of stabilised chlorine
// (trichlor/dichlor) or stabiliser adds to it until water is replaced. This module
// estimates the CYA added since the last CYA reading from the application log.
//
// The estimate is informative only: it never feeds the dosage math and never
// blocks anything — it prompts the user to measure CYA.

export interface CyaApplication {
  quantity_used: number;
  /** Unit of quantity_used (the product's stock unit) */
  unit: string;
  applied_at: string;
  /** Reference product linked to the user's product */
  catalog_key: string | null;
  /** Current concentration of the product (not snapshotted with the application) */
  concentration: number | null;
}

export interface CyaContribution {
  applied_at: string;
  product: string;
  cyaPpm: number;
}

export interface CyaEstimate {
  /** Last measured CYA (null = never measured) */
  baseline: number | null;
  baselineAt: string | null;
  /** CYA added by applications after the baseline (ppm) */
  added: number;
  /** baseline + added; when never measured, a lower bound equal to `added` */
  estimated: number;
  contributions: CyaContribution[];
  /** Applications of stabilised products that could not be converted (unit mismatch) */
  skipped: number;
  assumptions: string[];
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** CYA (ppm) added by one application, or null when it adds none / can't be computed */
export function cyaFromApplication(app: CyaApplication, volumeLiters: number): number | null {
  const item = getCatalogItem(app.catalog_key);
  if (!item || item.kind !== "linear" || volumeLiters <= 0) return null;

  const isStabilisedChlorine = item.effect === "chlorine" && item.cyaPerPpmCl !== undefined;
  const isStabiliser = item.effect === "stabilizer";
  if (!isStabilisedChlorine && !isStabiliser) return null;

  const grams = convertQuantity(app.quantity_used, app.unit, item.unit);
  if (grams === null || grams <= 0) return Number.NaN;

  const fraction = (app.concentration && app.concentration > 0 ? app.concentration : item.defaultConcentration) / 100;
  const volumeM3 = volumeLiters / 1000;
  // Inverse of the dose formula: Δppm = g × fraction ÷ (V(m³) × factor)
  const ppm = (grams * fraction) / (volumeM3 * item.gPerM3PerPpm);
  return isStabilisedChlorine ? ppm * item.cyaPerPpmCl! : ppm;
}

export function estimateCya({
  lastCya,
  applications,
  volumeLiters,
}: {
  lastCya: { value: number; measured_at: string } | null;
  applications: CyaApplication[];
  volumeLiters: number;
}): CyaEstimate {
  const since = lastCya ? new Date(lastCya.measured_at).getTime() : 0;
  const contributions: CyaContribution[] = [];
  let skipped = 0;

  for (const app of applications) {
    if (new Date(app.applied_at).getTime() <= since) continue;
    const ppm = cyaFromApplication(app, volumeLiters);
    if (ppm === null) continue;
    if (Number.isNaN(ppm)) {
      skipped++;
      continue;
    }
    contributions.push({
      applied_at: app.applied_at,
      product: getCatalogItem(app.catalog_key)!.name,
      cyaPpm: round1(ppm),
    });
  }

  const added = round1(contributions.reduce((sum, c) => sum + c.cyaPpm, 0));
  const assumptions = [
    "Conta só aplicações registradas no app, de produtos vinculados a tricloro, dicloro ou estabilizante.",
    "Usa a concentração atual do produto (não a da época da aplicação).",
    "Não considera trocas de água, chuva ou transbordo: o valor real tende a ser menor.",
  ];
  if (!lastCya) {
    assumptions.unshift("O estabilizante nunca foi medido: o valor é só o mínimo adicionado pelas aplicações.");
  }

  return {
    baseline: lastCya?.value ?? null,
    baselineAt: lastCya?.measured_at ?? null,
    added,
    estimated: round1((lastCya?.value ?? 0) + added),
    contributions,
    skipped,
    assumptions,
  };
}
