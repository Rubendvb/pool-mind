import type {
  DosageDetails,
  DosageEffect,
  DosageRecommendation,
  DosageSource,
  DosageUsageType,
  Measurement,
  PoolType,
  Product,
  ProductDosageRule,
} from "@/types";
import { getTodayBrazil } from "@/lib/utils/date";
import {
  DEFAULT_ITEM,
  getCatalogItem,
  type CatalogEffect,
  type CatalogItem,
  type LinearItem,
  type PhItem,
} from "./catalog";
import { acidDemand, isCarbonateError, sodaAshDemand } from "./carbonate";
import { interpolateDoseTable, sortDoseTable } from "./doseTable";
import { ENGINE_VERSION, TRICHLOR_CYA_PER_PPM_CL } from "./constants";
import { combinedChlorine } from "./parameters";
import { resolveRanges, type ResolvedRanges } from "./ranges";
import { partialDrainPercent, stabilizerWarnings } from "./safety";

// ─── Dosage engine ─────────────────────────────────────────────────────────
// Source priority for every correction:
//   1. manufacturer rule (product_dosage_rules)
//   2. the product's own formula (dosage_reference_*)
//   3. linked reference product (catalog_key) — exact stoichiometric formula
//   4. product concentration only (chlorine, alkalinity, hardness, stabiliser)
//   5. no product → default reference product for that correction
// Rule: never return a number without a formula and the data it needs. When data is
// missing, return amount 0 + blockedReason.

/** Names shown when the user has no product of that kind */
const FALLBACK_NAME: Record<CatalogEffect, string> = {
  alkalinity_up: "Bicarbonato de Sódio",
  ph_up: "pH+ (Barrilha)",
  ph_down: "pH- (Ácido Muriático)",
  hardness_up: "Cloreto de Cálcio",
  chlorine: "Triclorado 90%",
  stabilizer: "Estabilizante (ácido cianúrico)",
};

const PARAM_LABEL: Record<CatalogEffect, string> = {
  alkalinity_up: "alcalinidade (ppm)",
  ph_up: "pH",
  ph_down: "pH",
  hardness_up: "dureza (ppm)",
  chlorine: "cloro livre (ppm)",
  stabilizer: "estabilizante (ppm)",
};

const EFFECT_CATEGORY: Record<CatalogEffect, string> = {
  alkalinity_up: "alkalinity_up",
  ph_up: "ph_up",
  ph_down: "ph_down",
  hardness_up: "hardness_up",
  chlorine: "chlorine",
  stabilizer: "stabilizer",
};

const PH_UNCERTAINTY = "±30% (modelo de equilíbrio simplificado)";

const VOLUME_UNITS = new Set(["ml", "L"]);

interface Outcome {
  amount: number;
  unit: string;
  product: string;
  productId?: string;
  ruleName?: string;
  blockedReason?: string;
  details?: DosageDetails;
}

interface Ctx {
  m: Measurement;
  volumeLiters: number;
  volumeM3: number;
  products: Product[];
  rules: ProductDosageRule[];
  today: string;
  ranges: ResolvedRanges;
}

function baseDetails(
  source: DosageSource,
  formula: string,
  inputs: DosageDetails["inputs"],
  ranges: ResolvedRanges,
  extra: Partial<DosageDetails> = {}
): DosageDetails {
  return {
    formula,
    source,
    inputs,
    assumptions: [],
    warnings: [],
    rangesVersion: ranges.version,
    engineVersion: ENGINE_VERSION,
    ...extra,
  };
}

const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

/**
 * Decimals kept when rounding a dose up: the resolution is always 1 g / 1 ml, so a
 * dose in kg or L keeps 3 decimals. Rounding a kg/L dose up to a whole unit would
 * multiply small doses many times over (0.08 kg → 1 kg).
 */
const DOSE_DECIMALS: Record<string, number> = { kg: 3, L: 3 };

/**
 * Rounds a dose up (never below the computed amount) to 1 g / 1 ml in its own unit.
 * The tolerance absorbs floating-point noise (e.g. 0.3 × 1000 = 300.00000000000006),
 * which would otherwise add one whole gram or millilitre.
 */
export function roundUpDose(amount: number, unit: string): number {
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  const factor = 10 ** (DOSE_DECIMALS[unit] ?? 0);
  return Math.ceil(amount * factor - 1e-9) / factor;
}

// ─── Product helpers (kept from the v1 engine) ──────────────────────────────

function findBestProduct(products: Product[], category: string, today: string): Product | undefined {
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

function findRule(rules: ProductDosageRule[], productId: string, usageType: DosageUsageType) {
  return rules.find((r) => r.product_id === productId && r.usage_type === usageType && r.is_active);
}

// ─── Tier 1 & 2 ────────────────────────────────────────────────────────────

/** Current reading of the parameter a correction acts on (for manufacturer tables) */
function currentReading(effect: CatalogEffect, m: Measurement): number | null {
  switch (effect) {
    case "alkalinity_up":
      return m.alkalinity;
    case "ph_up":
    case "ph_down":
      return m.ph;
    case "chlorine":
      return m.chlorine;
    case "hardness_up":
      return m.hardness ?? null;
    case "stabilizer":
      return m.cya ?? null;
  }
}

const READING_LABEL: Record<CatalogEffect, string> = {
  alkalinity_up: "Alcalinidade medida (ppm)",
  ph_up: "pH medido",
  ph_down: "pH medido",
  hardness_up: "Dureza medida (ppm)",
  chlorine: "Cloro livre medido (mg/L)",
  stabilizer: "Estabilizante medido (ppm)",
};

function fromRule(rule: ProductDosageRule, p: Product, effect: CatalogEffect, ctx: Ctx): Outcome {
  if (rule.dose_table && rule.dose_table.length >= 2) return fromRuleTable(rule, rule.dose_table, p, effect, ctx);

  const amount = roundUpDose((ctx.volumeLiters / rule.reference_volume_liters) * rule.amount, rule.unit);
  return {
    amount,
    unit: rule.unit,
    product: p.name,
    productId: p.id,
    ruleName: rule.name,
    details: baseDetails(
      "manufacturer_rule",
      `${rule.amount} ${rule.unit} por ${rule.reference_volume_liters} L × volume`,
      {
        [`Regra "${rule.name}"`]: `${rule.amount} ${rule.unit} / ${rule.reference_volume_liters} L`,
        "Volume (L)": ctx.volumeLiters,
      },
      ctx.ranges,
      { assumptions: ["Regra cadastrada por você a partir do rótulo do fabricante."] }
    ),
  };
}

function fromRuleTable(
  rule: ProductDosageRule,
  table: NonNullable<ProductDosageRule["dose_table"]>,
  p: Product,
  effect: CatalogEffect,
  ctx: Ctx
): Outcome {
  const sorted = sortDoseTable(table);
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  const reading = currentReading(effect, ctx.m);
  const base = { unit: rule.unit, product: p.name, productId: p.id, ruleName: rule.name };
  const blocked = (reason: string): Outcome => ({ ...base, amount: 0, blockedReason: reason });

  if (reading === null) {
    return blocked(`Quantidade não calculada: a regra "${rule.name}" depende da medição, que não foi informada.`);
  }
  const result = interpolateDoseTable(sorted, reading);
  if (!result.ok) {
    return blocked(
      `Quantidade não calculada: a leitura ${reading} está fora da tabela do fabricante (${first.reading} a ${last.reading}). Confira o rótulo.`
    );
  }
  if (result.amount <= 0) {
    return blocked(`A tabela do fabricante indica dose zero para a leitura ${reading}. Meça de novo antes de aplicar.`);
  }

  const perRef = round(result.amount, 2);
  const warnings: string[] = [];
  if (result.extrapolated) {
    warnings.push(
      `A leitura ${reading} está fora da tabela (${first.reading} a ${last.reading}): dose estendida em linha reta a partir das linhas mais próximas. Confira no rótulo.`
    );
  }
  return {
    ...base,
    amount: roundUpDose((ctx.volumeLiters / rule.reference_volume_liters) * result.amount, rule.unit),
    details: baseDetails(
      "manufacturer_rule",
      `dose da tabela (interpolada na leitura) × volume ÷ ${rule.reference_volume_liters} L`,
      {
        [`Regra "${rule.name}"`]: `tabela de ${sorted.length} linhas (${first.reading}→${first.amount} … ${last.reading}→${last.amount} ${rule.unit})`,
        [READING_LABEL[effect]]: reading,
        [`Dose da tabela (${rule.unit} / ${rule.reference_volume_liters} L)`]: perRef,
        "Volume (L)": ctx.volumeLiters,
      },
      ctx.ranges,
      {
        assumptions: [
          "Tabela cadastrada por você a partir do rótulo do fabricante; valores entre linhas são interpolados em linha reta.",
          "O alvo é o definido pelo fabricante na tabela, que pode diferir do alvo usado pelo app.",
        ],
        warnings,
      }
    ),
  };
}

function fromProductFormula(delta: number, effect: CatalogEffect, p: Product, ctx: Ctx): Outcome {
  // required = (delta / effect_value) × reference_amount × (volume / reference_liters),
  // in the product's unit, rounded up to 1 g / 1 ml (roundUpDose).
  // delta rounded to 4 decimals to neutralise floating-point noise from subtraction
  const cleanDelta = Math.round(delta * 10000) / 10000;
  const amount = roundUpDose(
    (cleanDelta / p.dosage_effect_value!) * p.dosage_reference_amount! * (ctx.volumeLiters / p.dosage_reference_liters!),
    p.unit
  );
  return {
    amount,
    unit: p.unit,
    product: p.name,
    productId: p.id,
    details: baseDetails(
      "product_formula",
      `(Δ ÷ ${p.dosage_effect_value}) × ${p.dosage_reference_amount} ${p.unit} × (volume ÷ ${p.dosage_reference_liters} L)`,
      { [`Δ ${PARAM_LABEL[effect]}`]: round(cleanDelta, 4), "Volume (L)": ctx.volumeLiters },
      ctx.ranges,
      { assumptions: ["Fórmula cadastrada por você no produto."] }
    ),
  };
}

// ─── Tier 3–5: reference formulas ───────────────────────────────────────────

interface LinearOpts {
  item: LinearItem;
  delta: number;
  concentration: number;
  source: DosageSource;
  productName: string;
  productId?: string;
  /** When false, side effects of the specific compound are not attributed (tier 4) */
  attributeSideEffects: boolean;
  /** Dose unit override (tier 4: liquid chlorine in ml) */
  unit?: "g" | "ml";
}

function linearDose(o: LinearOpts, ctx: Ctx): Outcome {
  const fraction = o.concentration / 100;
  const raw = (o.delta * ctx.volumeM3 * o.item.gPerM3PerPpm) / fraction;
  const unit = o.unit ?? o.item.unit;
  const effect = o.item.effect;

  const sideEffects: NonNullable<DosageDetails["sideEffects"]> = [];
  const warnings: string[] = [];

  if (o.attributeSideEffects) {
    warnings.push(...o.item.warnings);
    if (o.item.cyaPerPpmCl) {
      const cyaAdded = o.delta * o.item.cyaPerPpmCl;
      sideEffects.push({ parameter: "Estabilizante (CYA)", delta: round(cyaAdded, 1), unit: "ppm" });
      warnings.push(...stabilizerWarnings(o.item, cyaAdded, ctx.m.cya, ctx.ranges.cya.warnMax));
    }
    if (o.item.hardnessPerPpmCl) {
      sideEffects.push({ parameter: "Dureza", delta: round(o.delta * o.item.hardnessPerPpmCl, 1), unit: "ppm" });
    }
  } else if (effect === "chlorine") {
    warnings.push(
      "Produto sem referência vinculada: efeitos no estabilizante, pH e dureza não foram calculados. Vincule-o a um produto de referência em Produtos."
    );
  }

  const assumptions = [
    unit === "ml"
      ? `Concentração em % m/v (gramas de ativo por 100 ml): ${o.concentration}%.`
      : `Concentração/pureza considerada: ${o.concentration}%.`,
  ];
  if (effect === "chlorine") {
    assumptions.push("Não considera a demanda de cloro da água (sol, matéria orgânica): remeça depois.");
  }

  return {
    amount: roundUpDose(raw, unit),
    unit,
    product: o.productName,
    productId: o.productId,
    details: baseDetails(
      o.source,
      `${unit === "ml" ? "ml" : "g"} = Δ × volume(m³) × ${round(o.item.gPerM3PerPpm, 3)} ÷ ${round(fraction, 4)}`,
      {
        [`Δ ${PARAM_LABEL[effect]}`]: round(o.delta, 2),
        "Volume (m³)": round(ctx.volumeM3, 2),
        "Fator (g/m³ por ppm)": round(o.item.gPerM3PerPpm, 3),
        [`Concentração (${o.item.concentrationLabel})`]: o.concentration,
      },
      ctx.ranges,
      {
        assumptions,
        warnings,
        sideEffects: sideEffects.length ? sideEffects : undefined,
        ppe: o.attributeSideEffects ? [...o.item.ppe] : undefined,
        instructions: o.attributeSideEffects ? o.item.instructions : undefined,
        retestAfterHours: o.item.retestAfterHours,
      }
    ),
  };
}

interface PhOpts {
  item: PhItem;
  concentration: number;
  source: DosageSource;
  productName: string;
  productId?: string;
  taForCalc: number;
  taProjected: boolean;
}

function phDose(o: PhOpts, ctx: Ctx): Outcome {
  const target = ctx.ranges.targets.ph;
  const cya = ctx.m.cya ?? 0;
  const raising = o.item.effect === "ph_up";
  const result = raising
    ? sodaAshDemand(ctx.m.ph, target, o.taForCalc, cya)
    : acidDemand(ctx.m.ph, target, o.taForCalc, cya);

  if (isCarbonateError(result)) {
    return {
      amount: 0,
      unit: o.item.unit,
      product: o.productName,
      productId: o.productId,
      blockedReason:
        result.error === "LOW_ALKALINITY"
          ? "Quantidade não calculada: alcalinidade baixa demais para estimar o pH. Corrija a alcalinidade primeiro."
          : "Quantidade não calculada: valores de medição inválidos.",
    };
  }

  const fraction = o.concentration / 100;
  const mol = result.mmolPerL * ctx.volumeM3; // mmol/L × m³ = mol
  const grams = (mol * o.item.molarMass) / fraction;
  const amount = o.item.density ? grams / o.item.density : grams;

  const assumptions = [
    `Alvo: pH ${target}.`,
    "Modelo de equilíbrio do carbonato, sistema fechado a 25 °C.",
    "A aeração (cascatas, hidromassagem) eleva o pH depois da aplicação.",
    ctx.m.cya === null || ctx.m.cya === undefined
      ? "Estabilizante (CYA) não medido: considerado 0."
      : `Inclui o efeito tampão do estabilizante (${ctx.m.cya} ppm).`,
    `Concentração considerada: ${o.concentration}% (${o.item.concentrationLabel}).`,
  ];
  const warnings = [
    "Aplique cerca de 2/3 da dose, aguarde a recirculação e meça de novo antes de completar.",
    ...o.item.warnings,
  ];
  if (o.taProjected) {
    warnings.unshift(
      "Dose calculada com a alcalinidade já corrigida (etapa anterior). Meça o pH de novo depois da etapa 1 antes de aplicar."
    );
  }

  return {
    amount: roundUpDose(amount, o.item.unit),
    unit: o.item.unit,
    product: o.productName,
    productId: o.productId,
    details: baseDetails(
      o.source,
      `${raising ? "Na₂CO₃" : "ácido"} (mol) = demanda (mmol/L) × volume(m³); ${o.item.unit} = mol × ${o.item.molarMass} ÷ ${round(fraction, 4)}${o.item.density ? ` ÷ ${o.item.density} g/ml` : ""}`,
      {
        "pH atual": ctx.m.ph,
        "pH alvo": target,
        [`Alcalinidade usada (ppm)${o.taProjected ? " — projetada" : ""}`]: round(o.taForCalc, 0),
        "Demanda (mmol/L)": round(result.mmolPerL, 4),
        "Volume (m³)": round(ctx.volumeM3, 2),
      },
      ctx.ranges,
      {
        assumptions,
        warnings,
        sideEffects: [
          { parameter: "Alcalinidade", delta: round(result.taAfter - o.taForCalc, 1), unit: "ppm" },
        ],
        uncertainty: PH_UNCERTAINTY,
        ppe: [...o.item.ppe],
        instructions: o.item.instructions,
        retestAfterHours: o.item.retestAfterHours,
      }
    ),
  };
}

// ─── Resolver ──────────────────────────────────────────────────────────────

interface ResolveOpts {
  effect: CatalogEffect;
  delta: number;
  usageType: DosageUsageType;
  /** pH only */
  taForCalc?: number;
  taProjected?: boolean;
  /** Override the default reference item (e.g. non-stabilised chlorine when CYA is high) */
  defaultItemKey?: string;
}

function catalogOutcome(
  item: CatalogItem,
  o: ResolveOpts,
  ctx: Ctx,
  concentration: number,
  source: DosageSource,
  productName: string,
  productId?: string
): Outcome {
  if (item.kind === "ph") {
    return phDose(
      {
        item,
        concentration,
        source,
        productName,
        productId,
        taForCalc: o.taForCalc ?? ctx.m.alkalinity,
        taProjected: o.taProjected ?? false,
      },
      ctx
    );
  }
  return linearDose(
    { item, delta: o.delta, concentration, source, productName, productId, attributeSideEffects: true },
    ctx
  );
}

function unitMismatchWarning(out: Outcome, p: Product): Outcome {
  if (!out.details || out.blockedReason) return out;
  const doseIsVolume = VOLUME_UNITS.has(out.unit);
  const stockIsVolume = VOLUME_UNITS.has(p.unit);
  if (doseIsVolume !== stockIsVolume) {
    out.details.warnings.push(
      `A dose está em ${out.unit}, mas o produto está cadastrado em ${p.unit}. Confira a unidade do produto ou o produto de referência vinculado.`
    );
  }
  return out;
}

function missingPurityReason(effect: CatalogEffect): string {
  switch (effect) {
    case "chlorine":
      return "Quantidade não calculada: informe o % de cloro ativo do produto (está na embalagem).";
    case "hardness_up":
      return "Quantidade não calculada: informe a pureza do produto (está na embalagem) e confira se o cloreto de cálcio é anidro ou di-hidratado.";
    case "ph_up":
    case "ph_down":
      return "Quantidade não calculada: informe a concentração do produto (está na embalagem).";
    default:
      return "Quantidade não calculada: informe a pureza do produto (está na embalagem).";
  }
}

function resolveDose(o: ResolveOpts, ctx: Ctx): Outcome {
  const p = findBestProduct(ctx.products, EFFECT_CATEGORY[o.effect], ctx.today);

  // Every dose scales with the volume: without a valid one there is no number to give
  if (!Number.isFinite(ctx.volumeLiters) || ctx.volumeLiters <= 0) {
    return {
      amount: 0,
      unit: p?.unit ?? getCatalogItem(DEFAULT_ITEM[o.effect])!.unit,
      product: p?.name ?? FALLBACK_NAME[o.effect],
      productId: p?.id,
      blockedReason: "Quantidade não calculada: informe o volume da piscina.",
    };
  }

  if (!p) {
    const item = getCatalogItem(o.defaultItemKey ?? DEFAULT_ITEM[o.effect])!;
    const name = o.defaultItemKey
      ? `${item.name} ${item.defaultConcentration}%`
      : FALLBACK_NAME[o.effect];
    const out = catalogOutcome(item, o, ctx, item.defaultConcentration, "reference_default", name);
    out.details?.assumptions.push(
      "Você não tem um produto deste tipo cadastrado: usado um produto de referência com concentração típica."
    );
    return out;
  }

  const rule = findRule(ctx.rules, p.id, o.usageType);
  if (rule) return fromRule(rule, p, o.effect, ctx);
  if (hasCustomDosage(p)) return fromProductFormula(o.delta, o.effect, p, ctx);

  const blocked = (reason: string): Outcome => ({
    amount: 0,
    unit: p.unit,
    product: p.name,
    productId: p.id,
    blockedReason: reason,
  });
  const linked = getCatalogItem(p.catalog_key);
  const isLinked = !!linked && linked.effect === o.effect;

  // pH needs the compound itself (the carbonate model), never just a percentage
  if ((o.effect === "ph_up" || o.effect === "ph_down") && !isLinked) {
    return blocked(
      "Quantidade não calculada: vincule este produto a um produto de referência e informe a concentração da embalagem (Produtos → editar), ou cadastre a regra de dosagem do rótulo."
    );
  }

  // A user's product is dosed only with the strength from its label: no typical value
  // is assumed (user decision, 2026-12-05)
  if (p.concentration === null || !(p.concentration > 0)) return blocked(missingPurityReason(o.effect));

  if (isLinked) {
    const out = catalogOutcome(linked, o, ctx, p.concentration, "catalog", p.name, p.id);
    return unitMismatchWarning(out, p);
  }

  // Tier 4: product without reference — the concentration is enough for linear doses
  const defaultItem = getCatalogItem(DEFAULT_ITEM[o.effect]) as LinearItem;
  const isLiquid = VOLUME_UNITS.has(p.unit);
  return linearDose(
    {
      item: defaultItem,
      delta: o.delta,
      concentration: p.concentration,
      source: "concentration",
      productName: p.name,
      productId: p.id,
      attributeSideEffects: false,
      unit: o.effect === "chlorine" && isLiquid ? "ml" : "g",
    },
    ctx
  );
}

function toRec(
  out: Outcome,
  effect: CatalogEffect,
  priority: DosageRecommendation["priority"],
  group: number,
  extra: Partial<DosageRecommendation> = {}
): DosageRecommendation & { group: number } {
  return { ...out, action: "add", effect, priority, group, ...extra };
}

// ─── Public API ────────────────────────────────────────────────────────────

export function calcDosages(
  m: Measurement,
  volumeLiters: number,
  products: Product[] = [],
  rules: ProductDosageRule[] = [],
  opts: { poolType?: PoolType } = {}
): DosageRecommendation[] {
  const ranges = resolveRanges({ poolType: opts.poolType, cya: m.cya });
  const ctx: Ctx = {
    m,
    volumeLiters,
    volumeM3: volumeLiters / 1000,
    products,
    rules,
    today: getTodayBrazil(),
    ranges,
  };
  const recs: (DosageRecommendation & { group: number })[] = [];
  const reduce = (
    effect: DosageEffect,
    product: string,
    note: string,
    priority: DosageRecommendation["priority"],
    group: number
  ) => recs.push({ product, amount: 0, unit: "", action: "reduce", effect, priority, note, group });

  // Step 1 — total alkalinity (buffer) first: the pH dose depends on it
  let taForPh = m.alkalinity;
  let taProjected = false;
  if (m.alkalinity < ranges.alkalinity.min) {
    const target = ranges.targets.alkalinity;
    const out = resolveDose(
      { effect: "alkalinity_up", delta: target - m.alkalinity, usageType: "alkalinity_correction" },
      ctx
    );
    recs.push(toRec(out, "alkalinity_up", "soon", 1));
    if (!out.blockedReason) {
      taForPh = target;
      taProjected = true;
    }
  } else if (m.alkalinity > ranges.alkalinity.max) {
    reduce(
      "alkalinity_down",
      "Alcalinidade alta",
      "Reduza em etapas com redutor de pH e aeração, seguindo o procedimento do fabricante. Meça pH e alcalinidade entre as etapas.",
      "soon",
      1
    );
  }

  // Step 2 — pH
  if (m.ph < ranges.ph.min || m.ph > ranges.ph.max) {
    const raising = m.ph < ranges.ph.min;
    const delta = raising ? ranges.ph.min - m.ph : m.ph - ranges.ph.max;
    const out = resolveDose(
      {
        effect: raising ? "ph_up" : "ph_down",
        delta,
        usageType: "ph_correction",
        taForCalc: taForPh,
        taProjected,
      },
      ctx
    );
    recs.push(
      toRec(out, raising ? "ph_up" : "ph_down", delta > 0.4 ? "urgent" : "soon", 2, {
        requiresRetest: taProjected && !out.blockedReason ? true : undefined,
      })
    );
  }

  // Step 3 — sanitiser
  if (m.chlorine < ranges.chlorine.min) {
    const isShock = m.chlorine < 0.5;
    const delta = ranges.chlorine.min - m.chlorine;
    // Without a product of their own, steer away from stabilised chlorine when CYA is high
    const trichlorCya = delta * TRICHLOR_CYA_PER_PPM_CL;
    const cyaTooHigh = m.cya !== null && m.cya !== undefined && m.cya + trichlorCya > ranges.cya.warnMax;
    const out = resolveDose(
      {
        effect: "chlorine",
        delta,
        usageType: isShock ? "shock" : "maintenance",
        defaultItemKey: cyaTooHigh ? "hipoclorito_calcio" : undefined,
      },
      ctx
    );
    recs.push(toRec(out, "chlorine", isShock ? "urgent" : "soon", 3));
  } else if (m.chlorine > ranges.chlorine.max) {
    reduce("chlorine_down", "Cloro Livre", "Aguardar dissipação natural", m.chlorine > 5 ? "urgent" : "soon", 3);
  }

  const cc = combinedChlorine(m);
  if (cc !== null && cc > ranges.combinedChlorine.warnMax) {
    reduce(
      "combined_chlorine",
      "Cloro combinado (cloraminas)",
      `Cloro combinado em ${cc} mg/L indica cloraminas (cheiro forte, irritação). Aumente a filtração e a ventilação. A supercloração exige cálculo específico: consulte um profissional.`,
      cc > 1 ? "urgent" : "soon",
      3
    );
  }

  // Step 4 — hardness and stabiliser
  if (m.hardness !== null && m.hardness > 0 && m.hardness < ranges.hardness.min) {
    const out = resolveDose(
      { effect: "hardness_up", delta: ranges.hardness.min - m.hardness, usageType: "custom" },
      ctx
    );
    recs.push(toRec(out, "hardness_up", "soon", 4));
  }

  if (m.cya !== null && m.cya !== undefined) {
    if (m.cya < ranges.cya.min) {
      const out = resolveDose(
        { effect: "stabilizer", delta: ranges.cya.min - m.cya, usageType: "custom" },
        ctx
      );
      recs.push(toRec(out, "stabilizer", "soon", 4));
    } else if (m.cya > ranges.cya.max) {
      const pct = partialDrainPercent(m.cya, ranges.cya.max);
      reduce(
        "stabilizer_down",
        "Estabilizante (CYA) alto",
        `Troque cerca de ${pct}% da água (com água sem estabilizante) para voltar a ${ranges.cya.max} ppm. Enquanto isso, mantenha o cloro livre em pelo menos ${ranges.chlorine.min} mg/L.`,
        m.cya > ranges.cya.warnMax ? "urgent" : "soon",
        4
      );
    }
  }

  return recs
    .sort((a, b) => a.group - b.group)
    .map((r, i) => {
      const rec: DosageRecommendation & { group?: number } = { ...r, step: i + 1 };
      delete rec.group;
      return rec;
    });
}
