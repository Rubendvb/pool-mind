import type {
  Measurement,
  ChemicalParameter,
  ParameterStatus,
  DosageRecommendation,
  Product,
  ProductDosageRule,
  DosageUsageType,
} from "@/types";
import { getTodayBrazil } from "@/lib/utils/date";

const IDEALS = {
  ph: { min: 7.2, max: 7.6 },
  chlorine: { min: 1.0, max: 3.0 },
  alkalinity: { min: 80, max: 120 },
  hardness: { min: 200, max: 400 },
};

function getStatus(value: number, min: number, max: number): ParameterStatus {
  if (value >= min && value <= max) return "ok";
  const range = max - min;
  const tolerance = range * 0.25;
  if (value >= min - tolerance && value <= max + tolerance) return "warning";
  return "danger";
}

export function buildParameters(m: Measurement): ChemicalParameter[] {
  return [
    {
      key: "ph",
      label: "pH",
      value: m.ph,
      unit: "",
      ideal: IDEALS.ph,
      status: getStatus(m.ph, IDEALS.ph.min, IDEALS.ph.max),
    },
    {
      key: "chlorine",
      label: "Cloro Livre",
      value: m.chlorine,
      unit: "mg/L",
      ideal: IDEALS.chlorine,
      status: getStatus(m.chlorine, IDEALS.chlorine.min, IDEALS.chlorine.max),
    },
    {
      key: "alkalinity",
      label: "Alcalinidade",
      value: m.alkalinity,
      unit: "ppm",
      ideal: IDEALS.alkalinity,
      status: getStatus(
        m.alkalinity,
        IDEALS.alkalinity.min,
        IDEALS.alkalinity.max
      ),
    },
    {
      key: "hardness",
      label: "Dureza",
      value: m.hardness,
      unit: "mg/L",
      ideal: IDEALS.hardness,
      // Treat 0 as unknown — a reading of 0 hardness is not physically plausible
      // and almost certainly means "not measured".
      status:
        m.hardness !== null && m.hardness > 0
          ? getStatus(m.hardness, IDEALS.hardness.min, IDEALS.hardness.max)
          : "unknown",
    },
  ];
}

// ─── Stoichiometric constants ───────────────────────────────────────────────
// Grams of PURE compound per m³ of water (1 m³ = 1000 L) to raise a parameter by 1 ppm.
// ppm ≡ mg/L, so "g per m³ per ppm" is numerically the mg/L of compound needed per ppm.
//
// Alkalinity (as CaCO3) with sodium bicarbonate (NaHCO3):
//   1 ppm CaCO3 = 0.02 meq/L; NaHCO3 equivalent weight = 84 g/eq → 0.02 × 84 = 1.68 mg/L
const NAHCO3_G_PER_M3_PER_PPM = 1.68;
// Calcium hardness (as CaCO3) with anhydrous calcium chloride (CaCl2):
//   molar mass ratio CaCl2 / CaCO3 = 110.98 / 100.09 ≈ 1.11
const CACL2_G_PER_M3_PER_PPM = 1.11;
// Free chlorine: 1 ppm in 1 m³ = 1 g of AVAILABLE chlorine.
// Product mass = Δppm × V(m³) ÷ (available-chlorine fraction).
const CHLORINE_G_PER_M3_PER_PPM = 1;

// Reference concentrations (%) assumed by the generic formulas when the user has no product.
// The concentration-adjust tier scales by (reference / product concentration).
const REF_CONCENTRATION = {
  chlorine: 90,        // Triclorado 90% de cloro disponível
  alkalinity_up: 100,  // Bicarbonato de Sódio puro
  hardness_up: 100,    // Cloreto de Cálcio anidro puro
} as const;

// pH has no generic formula: the dose needed to shift pH depends on total alkalinity
// (buffer capacity) and on the product's strength. A linear "Δ pH → grams" rule is
// wrong, so a number is only produced from a manufacturer rule or the product's own
// dosage formula (taken from the label).
const PH_BLOCKED_REASON =
  "Quantidade não calculada: a dose de pH depende da alcalinidade e do produto. Cadastre a regra de dosagem do rótulo em Produtos.";

function findBestProduct(
  products: Product[],
  category: string,
  today: string
): Product | undefined {
  return products.find(
    (p) =>
      p.category === category &&
      p.is_active &&
      (p.expiration_date === null || p.expiration_date >= today) &&
      (p.quantity === null || p.quantity > 0)
  );
}

function hasCustomDosage(p: Product): boolean {
  return (
    p.dosage_reference_amount !== null &&
    p.dosage_reference_liters !== null &&
    p.dosage_effect_value !== null &&
    p.dosage_effect_value > 0
  );
}

// Applies the custom dosage formula stored on the product.
// required = ceil((delta / effect_value) * reference_amount * (volume / reference_liters))
// Delta is rounded to 4 decimal places to neutralise floating-point noise from subtraction.
function calcProductDosage(
  delta: number,
  volumeLiters: number,
  p: Product
): number {
  const cleanDelta = Math.round(delta * 10000) / 10000;
  return Math.ceil(
    (cleanDelta / p.dosage_effect_value!) *
      p.dosage_reference_amount! *
      (volumeLiters / p.dosage_reference_liters!)
  );
}

function findRule(
  rules: ProductDosageRule[],
  productId: string,
  usageType: DosageUsageType
): ProductDosageRule | undefined {
  return rules.find(
    (r) => r.product_id === productId && r.usage_type === usageType && r.is_active
  );
}

function calcRuleDosage(volumeLiters: number, rule: ProductDosageRule): number {
  return Math.ceil((volumeLiters / rule.reference_volume_liters) * rule.amount);
}

// Resolves amount + label + unit using four-tier priority:
//   1. Matching dosage rule (usage_type-aware, most specific)
//   2. Custom dosage formula (product-level formula)
//   3. Concentration-adjusted stoichiometric formula (skipped when refConcentration is null)
//   4. Stoichiometric formula for the reference product (no product configured)
// When genericAmount is null there is no validated generic formula: tiers 3–4 produce
// no number and the recommendation carries a blockedReason instead.
function resolveAmount(
  delta: number,
  volumeLiters: number,
  genericAmount: number | null,
  refConcentration: number | null,
  userProduct: Product | undefined,
  fallbackName: string,
  fallbackUnit: string,
  rules: ProductDosageRule[],
  usageType: DosageUsageType,
  blockedReason?: string
): {
  amount: number;
  productName: string;
  unit: string;
  productId?: string;
  ruleName?: string;
  blockedReason?: string;
} {
  const blocked = { amount: 0, blockedReason };

  if (!userProduct) {
    return genericAmount === null
      ? { ...blocked, productName: fallbackName, unit: fallbackUnit }
      : { amount: Math.ceil(genericAmount), productName: fallbackName, unit: fallbackUnit };
  }

  const productName = userProduct.name;
  const productId = userProduct.id;

  const rule = findRule(rules, productId, usageType);
  if (rule) {
    return {
      amount: calcRuleDosage(volumeLiters, rule),
      productName,
      unit: rule.unit,
      productId,
      ruleName: rule.name,
    };
  }

  const unit = userProduct.unit;

  if (hasCustomDosage(userProduct)) {
    return { amount: calcProductDosage(delta, volumeLiters, userProduct), productName, unit, productId };
  }

  if (genericAmount === null) {
    return { ...blocked, productName, unit, productId };
  }

  if (refConcentration !== null && userProduct.concentration !== null && userProduct.concentration > 0) {
    return {
      amount: Math.ceil(genericAmount * (refConcentration / userProduct.concentration)),
      productName,
      unit,
      productId,
    };
  }

  return { amount: Math.ceil(genericAmount), productName, unit, productId };
}

type Resolved = ReturnType<typeof resolveAmount>;

function toRec({ productName, ...rest }: Resolved) {
  return { ...rest, product: productName };
}

export function calcDosages(
  m: Measurement,
  volumeLiters: number,
  products: Product[] = [],
  rules: ProductDosageRule[] = []
): DosageRecommendation[] {
  const today = getTodayBrazil();
  const volumeM3 = volumeLiters / 1000;
  const recs: DosageRecommendation[] = [];

  // pH correction — no generic formula (see PH_BLOCKED_REASON)
  if (m.ph < IDEALS.ph.min || m.ph > IDEALS.ph.max) {
    const raising = m.ph < IDEALS.ph.min;
    const delta = raising ? IDEALS.ph.min - m.ph : m.ph - IDEALS.ph.max;
    const userProduct = findBestProduct(products, raising ? "ph_up" : "ph_down", today);
    const resolved = resolveAmount(
      delta, volumeLiters, null, null, userProduct,
      raising ? "pH+ (Barrilha)" : "pH- (Ácido Muriático)",
      raising ? "g" : "ml",
      rules, "ph_correction", PH_BLOCKED_REASON
    );
    recs.push({ ...toRec(resolved), action: "add", priority: delta > 0.4 ? "urgent" : "soon" });
  }

  // Chlorine correction — low value picks shock vs maintenance based on severity
  if (m.chlorine < IDEALS.chlorine.min) {
    const isShock = m.chlorine < 0.5;
    const usageType: DosageUsageType = isShock ? "shock" : "maintenance";
    const delta = IDEALS.chlorine.min - m.chlorine;
    const genericAmount =
      (delta * volumeM3 * CHLORINE_G_PER_M3_PER_PPM) / (REF_CONCENTRATION.chlorine / 100);
    const userProduct = findBestProduct(products, "chlorine", today);
    const resolved = resolveAmount(
      delta, volumeLiters, genericAmount, REF_CONCENTRATION.chlorine,
      userProduct, "Triclorado 90%", "g", rules, usageType
    );
    recs.push({ ...toRec(resolved), action: "add", priority: isShock ? "urgent" : "soon" });
  } else if (m.chlorine > IDEALS.chlorine.max) {
    recs.push({ product: "Cloro Livre", amount: 0, unit: "", action: "reduce", priority: m.chlorine > 5 ? "urgent" : "soon" });
  }

  // Alkalinity correction — targets the middle of the ideal range (100 ppm)
  if (m.alkalinity < IDEALS.alkalinity.min) {
    const target = (IDEALS.alkalinity.min + IDEALS.alkalinity.max) / 2;
    const delta = target - m.alkalinity;
    const genericAmount = delta * volumeM3 * NAHCO3_G_PER_M3_PER_PPM;
    const userProduct = findBestProduct(products, "alkalinity_up", today);
    const resolved = resolveAmount(
      delta, volumeLiters, genericAmount, REF_CONCENTRATION.alkalinity_up,
      userProduct, "Bicarbonato de Sódio", "g", rules, "alkalinity_correction"
    );
    recs.push({ ...toRec(resolved), action: "add", priority: "soon" });
  }

  // Hardness correction (skip if null or 0 — treated as "not measured")
  if (m.hardness !== null && m.hardness > 0 && m.hardness < IDEALS.hardness.min) {
    const delta = IDEALS.hardness.min - m.hardness;
    const genericAmount = delta * volumeM3 * CACL2_G_PER_M3_PER_PPM;
    const userProduct = findBestProduct(products, "hardness_up", today);
    const resolved = resolveAmount(
      delta, volumeLiters, genericAmount, REF_CONCENTRATION.hardness_up,
      userProduct, "Cloreto de Cálcio", "g", rules, "custom"
    );
    recs.push({ ...toRec(resolved), action: "add", priority: "soon" });
  }

  return recs;
}

// True when at least one parameter was not measured — the overall status then
// reflects only the parameters that were, and the UI should say so.
export function isIncomplete(params: ChemicalParameter[]): boolean {
  return params.some((p) => p.status === "unknown");
}

export function overallStatus(params: ChemicalParameter[]): ParameterStatus {
  if (params.some((p) => p.status === "danger")) return "danger";
  if (params.some((p) => p.status === "warning")) return "warning";
  return "ok";
}
