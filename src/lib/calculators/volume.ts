export type PoolShape = "rectangular" | "round" | "oval";

// All dimensions in meters; result in liters
export function calcRectangular(length: number, width: number, depth: number): number {
  return length * width * depth * 1000;
}

export function calcRound(diameter: number, depth: number): number {
  return Math.PI * (diameter / 2) ** 2 * depth * 1000;
}

export function calcOval(length: number, width: number, depth: number): number {
  return length * width * depth * 0.785 * 1000;
}

export function avgDepth(shallow: number, deep: number): number {
  return (shallow + deep) / 2;
}

// ─── Pool geometry (Phase 9) ────────────────────────────────────────────────

export const POOL_SHAPES = ["rectangular", "square", "round", "oval", "free"] as const;
export type PoolShapeFull = (typeof POOL_SHAPES)[number];

export interface GeometryInput {
  shape: PoolShapeFull;
  length?: number | null;   // m
  width?: number | null;    // m
  diameter?: number | null; // m
  depthMin?: number | null; // m (shallow end)
  depthMax?: number | null; // m (deep end)
  /** Liters to add (+) or discount (−): steps, beach entry, spa… */
  adjustmentLiters?: number | null;
}

export interface GeometryResult {
  surfaceAreaM2: number;
  avgDepthM: number;
  volumeLiters: number;
}

const positive = (n: number | null | undefined): n is number =>
  typeof n === "number" && Number.isFinite(n) && n > 0;

function surfaceArea(g: GeometryInput): number | null {
  switch (g.shape) {
    case "rectangular":
      return positive(g.length) && positive(g.width) ? g.length * g.width : null;
    case "square":
      return positive(g.length) ? g.length * g.length : null;
    case "round":
      return positive(g.diameter) ? Math.PI * (g.diameter / 2) ** 2 : null;
    case "oval":
      // Same 0.785 (≈ π/4) factor used by calcOval
      return positive(g.length) && positive(g.width) ? g.length * g.width * 0.785 : null;
    case "free":
      return null;
  }
}

/** Average depth from shallow/deep ends; a single value means constant depth. */
export function resolveAvgDepth(min?: number | null, max?: number | null): number | null {
  if (positive(min) && positive(max)) return avgDepth(min, max);
  if (positive(min)) return min;
  if (positive(max)) return max;
  return null;
}

/**
 * Surface area, average depth and volume for a pool shape.
 * Returns null when the shape is "free" or dimensions are missing — the user then
 * types the volume manually.
 */
export function calcPoolGeometry(g: GeometryInput): GeometryResult | null {
  const area = surfaceArea(g);
  const depth = resolveAvgDepth(g.depthMin, g.depthMax);
  if (area === null || depth === null) return null;

  const volume = area * depth * 1000 + (g.adjustmentLiters ?? 0);
  if (volume <= 0) return null;

  return {
    surfaceAreaM2: Math.round(area * 100) / 100,
    avgDepthM: Math.round(depth * 100) / 100,
    volumeLiters: Math.round(volume),
  };
}
