import type { ProductCategory, ProductUnit } from "@/types";
import {
  AVAILABLE_CL_PER_PPM,
  CACL2_2H2O_PER_PPM_CH,
  CACL2_PER_PPM_CH,
  CALHYPO_CH_PER_PPM_CL,
  CYA_PER_PPM,
  DICHLOR_CYA_PER_PPM_CL,
  MOLAR_MASS,
  NAHCO3_PER_PPM_TA,
  TRICHLOR_CYA_PER_PPM_CL,
} from "./constants";

// ─── Reference product catalog ─────────────────────────────────────────────
// Products whose active compound has a fixed, known stoichiometry. The formula is
// exact; the DEFAULT purity/strength is a typical commercial value ("referência —
// validar") and is overridden by the concentration the user registers on the product.
//
// PPE, instructions and timings are reference values shown to the user. They never
// replace the manufacturer's label or SDS (FDS/FISPQ).

export type CatalogEffect =
  | "alkalinity_up"
  | "ph_up"
  | "ph_down"
  | "hardness_up"
  | "chlorine"
  | "stabilizer";

interface BaseItem {
  key: string;
  name: string;
  category: ProductCategory;
  effect: CatalogEffect;
  activeCompound: string;
  /** Default strength (%) — overridden by product.concentration */
  defaultConcentration: number;
  /** What the % means, shown to the user */
  concentrationLabel: string;
  /** Unit of the computed dose: g for solids, ml for liquids */
  unit: Extract<ProductUnit, "g" | "ml">;
  ppe: string[];
  instructions: string;
  retestAfterHours: number;
  warnings: string[];
}

/** Dose = Δppm × V(m³) × gPerM3PerPpm ÷ (concentration/100) */
export interface LinearItem extends BaseItem {
  kind: "linear";
  gPerM3PerPpm: number;
  /** For liquids sold as % m/v: concentration/100 is g per ml, so the dose is already in ml */
  cyaPerPpmCl?: number;
  hardnessPerPpmCl?: number;
  stabilized?: boolean;
}

/** Dose from the carbonate model: mmol/L × V(m³) = mol → g (÷ fraction) → ml (÷ density) */
export interface PhItem extends BaseItem {
  kind: "ph";
  molarMass: number;
  /** g/ml — present for liquids */
  density?: number;
}

export type CatalogItem = LinearItem | PhItem;

const GLOVES_GOGGLES = ["Luvas de borracha", "Óculos de proteção"];
const NEVER_MIX =
  "Nunca misture com outros produtos. Dissolva em um balde com água da própria piscina (sempre o produto na água, nunca a água no produto) e distribua com a bomba ligada.";

export const CATALOG = [
  {
    key: "bicarbonato_sodio",
    name: "Bicarbonato de sódio",
    category: "alkalinity_up",
    effect: "alkalinity_up",
    kind: "linear",
    activeCompound: "NaHCO₃",
    defaultConcentration: 99,
    concentrationLabel: "pureza",
    unit: "g",
    gPerM3PerPpm: NAHCO3_PER_PPM_TA,
    ppe: ["Luvas"],
    instructions: NEVER_MIX,
    retestAfterHours: 6,
    warnings: ["Eleva levemente o pH. Meça o pH novamente depois de aplicar."],
  },
  {
    key: "barrilha",
    name: "Barrilha (carbonato de sódio)",
    category: "ph_up",
    effect: "ph_up",
    kind: "ph",
    activeCompound: "Na₂CO₃",
    defaultConcentration: 99,
    concentrationLabel: "pureza",
    unit: "g",
    molarMass: MOLAR_MASS.Na2CO3,
    ppe: GLOVES_GOGGLES,
    instructions: NEVER_MIX,
    retestAfterHours: 6,
    warnings: ["Também eleva a alcalinidade."],
  },
  {
    key: "acido_muriatico",
    name: "Ácido muriático (clorídrico)",
    category: "ph_down",
    effect: "ph_down",
    kind: "ph",
    activeCompound: "HCl",
    defaultConcentration: 31.45,
    concentrationLabel: "% m/m de HCl",
    unit: "ml",
    molarMass: MOLAR_MASS.HCl,
    density: 1.16,
    ppe: ["Luvas de borracha", "Óculos de proteção", "Ambiente ventilado"],
    instructions:
      "Nunca misture com cloro (libera gás tóxico). Dilua em balde plástico com água da piscina — sempre o ácido na água, nunca a água no ácido — e despeje perto do retorno com a bomba ligada.",
    retestAfterHours: 4,
    warnings: ["Também reduz a alcalinidade."],
  },
  {
    key: "bissulfato_sodio",
    name: "Redutor de pH seco (bissulfato de sódio)",
    category: "ph_down",
    effect: "ph_down",
    kind: "ph",
    activeCompound: "NaHSO₄",
    defaultConcentration: 93,
    concentrationLabel: "pureza",
    unit: "g",
    molarMass: MOLAR_MASS.NaHSO4,
    ppe: GLOVES_GOGGLES,
    instructions: NEVER_MIX,
    retestAfterHours: 4,
    warnings: ["Também reduz a alcalinidade.", "Uso contínuo aumenta sulfatos na água."],
  },
  {
    key: "cloreto_calcio_anidro",
    name: "Cloreto de cálcio anidro",
    category: "hardness_up",
    effect: "hardness_up",
    kind: "linear",
    activeCompound: "CaCl₂",
    defaultConcentration: 94,
    concentrationLabel: "pureza",
    unit: "g",
    gPerM3PerPpm: CACL2_PER_PPM_CH,
    ppe: GLOVES_GOGGLES,
    instructions: `${NEVER_MIX} A dissolução esquenta a água do balde.`,
    retestAfterHours: 24,
    warnings: [],
  },
  {
    key: "cloreto_calcio_dihidratado",
    name: "Cloreto de cálcio di-hidratado",
    category: "hardness_up",
    effect: "hardness_up",
    kind: "linear",
    activeCompound: "CaCl₂·2H₂O",
    defaultConcentration: 99,
    concentrationLabel: "pureza",
    unit: "g",
    gPerM3PerPpm: CACL2_2H2O_PER_PPM_CH,
    ppe: GLOVES_GOGGLES,
    instructions: NEVER_MIX,
    retestAfterHours: 24,
    warnings: [],
  },
  {
    key: "tricloro",
    name: "Tricloro (pastilha ou granulado)",
    category: "chlorine",
    effect: "chlorine",
    kind: "linear",
    activeCompound: "Ácido tricloroisocianúrico",
    defaultConcentration: 90,
    concentrationLabel: "% de cloro disponível",
    unit: "g",
    gPerM3PerPpm: AVAILABLE_CL_PER_PPM,
    cyaPerPpmCl: TRICHLOR_CYA_PER_PPM_CL,
    stabilized: true,
    ppe: GLOVES_GOGGLES,
    instructions:
      "Use no clorador/flutuador ou dissolva conforme o rótulo. Nunca misture com outro tipo de cloro nem com ácidos.",
    retestAfterHours: 2,
    warnings: ["Reduz pH e alcalinidade com o uso contínuo."],
  },
  {
    key: "dicloro",
    name: "Dicloro granulado (di-hidratado)",
    category: "chlorine",
    effect: "chlorine",
    kind: "linear",
    activeCompound: "Dicloroisocianurato de sódio",
    defaultConcentration: 56,
    concentrationLabel: "% de cloro disponível",
    unit: "g",
    gPerM3PerPpm: AVAILABLE_CL_PER_PPM,
    cyaPerPpmCl: DICHLOR_CYA_PER_PPM_CL,
    stabilized: true,
    ppe: GLOVES_GOGGLES,
    instructions: `${NEVER_MIX} Nunca misture com outro tipo de cloro.`,
    retestAfterHours: 2,
    warnings: [],
  },
  {
    key: "hipoclorito_calcio",
    name: "Hipoclorito de cálcio",
    category: "chlorine",
    effect: "chlorine",
    kind: "linear",
    activeCompound: "Ca(OCl)₂",
    defaultConcentration: 65,
    concentrationLabel: "% de cloro disponível",
    unit: "g",
    gPerM3PerPpm: AVAILABLE_CL_PER_PPM,
    hardnessPerPpmCl: CALHYPO_CH_PER_PPM_CL,
    ppe: GLOVES_GOGGLES,
    instructions: `${NEVER_MIX} Nunca misture com tricloro/dicloro: risco de reação violenta.`,
    retestAfterHours: 2,
    warnings: ["Eleva o pH."],
  },
  {
    key: "hipoclorito_sodio",
    name: "Cloro líquido (hipoclorito de sódio)",
    category: "chlorine",
    effect: "chlorine",
    kind: "linear",
    activeCompound: "NaOCl",
    defaultConcentration: 12,
    concentrationLabel: "% m/v de cloro ativo",
    unit: "ml",
    gPerM3PerPpm: AVAILABLE_CL_PER_PPM,
    ppe: GLOVES_GOGGLES,
    instructions:
      "Despeje diretamente perto do retorno com a bomba ligada. Nunca misture com ácido nem com outro cloro.",
    retestAfterHours: 1,
    warnings: [
      "Perde força com o tempo e com calor: a dose real pode ser maior que a calculada.",
      "Eleva o pH.",
    ],
  },
  {
    key: "acido_cianurico",
    name: "Estabilizante (ácido cianúrico)",
    category: "stabilizer",
    effect: "stabilizer",
    kind: "linear",
    activeCompound: "Ácido cianúrico",
    defaultConcentration: 99,
    concentrationLabel: "pureza",
    unit: "g",
    gPerM3PerPpm: CYA_PER_PPM,
    ppe: ["Luvas", "Máscara contra pó"],
    instructions:
      "Dissolve devagar: coloque em uma meia/saco no skimmer ou pré-dissolva em água morna. Nunca misture com outros produtos.",
    retestAfterHours: 72,
    warnings: [
      "O estabilizante não se degrada: só sai com troca de água. Não exceda a dose.",
      "Só faz sentido em piscinas expostas ao sol.",
    ],
  },
] as const satisfies readonly CatalogItem[];

export type CatalogKey = (typeof CATALOG)[number]["key"];

export const CATALOG_KEYS = CATALOG.map((i) => i.key) as [CatalogKey, ...CatalogKey[]];

const BY_KEY = new Map<string, CatalogItem>(CATALOG.map((i) => [i.key, i]));

export function getCatalogItem(key: string | null | undefined): CatalogItem | undefined {
  return key ? BY_KEY.get(key) : undefined;
}

/** Items to offer for a product category in the product form */
export function catalogForCategory(category: ProductCategory): CatalogItem[] {
  return CATALOG.filter((i) => i.category === category);
}

/** Item used when the user has no product of that kind */
export const DEFAULT_ITEM: Record<CatalogEffect, CatalogKey> = {
  alkalinity_up: "bicarbonato_sodio",
  ph_up: "barrilha",
  ph_down: "acido_muriatico",
  hardness_up: "cloreto_calcio_anidro",
  chlorine: "tricloro",
  stabilizer: "acido_cianurico",
};
