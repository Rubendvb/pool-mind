/** Lining (revestimento). vinil/fibra use the lower hardness range. */
export type PoolType = "vinil" | "fibra" | "alvenaria" | "azulejo" | "pastilha" | "pintura" | "outro";

export type PoolShape = "rectangular" | "square" | "round" | "oval" | "free";

export interface Pool {
  id: string;
  user_id: string;
  name: string;
  volume: number; // litros — fonte de verdade para as dosagens
  type: PoolType;
  created_at: string;
  // Phase 9: geometry (optional until migration 013 is applied)
  shape?: PoolShape;
  length_m?: number | null;
  width_m?: number | null;
  diameter_m?: number | null;
  depth_min_m?: number | null;
  depth_max_m?: number | null;
  volume_adjustment_l?: number;
  surface_area_m2?: number | null;
  installed_at?: string | null;
}

export type ParameterStatus = "ok" | "warning" | "danger" | "unknown";

export interface ChemicalParameter {
  key: string;
  label: string;
  value: number | null;
  unit: string;
  ideal: { min: number; max: number };
  status: ParameterStatus;
  /** Informative only (e.g. temperature): no ideal range/status shown */
  informational?: boolean;
}

export interface Measurement {
  id: string;
  pool_id: string;
  measured_at: string; // ISO string
  ph: number;
  chlorine: number; // cloro livre (mg/L)
  alkalinity: number; // alcalinidade total (ppm)
  hardness: number | null; // dureza (mg/L) — opcional
  total_chlorine?: number | null; // cloro total (mg/L) — opcional; combinado = total − livre
  cya?: number | null; // ácido cianúrico / estabilizante (ppm) — opcional
  temperature?: number | null; // °C — opcional, informativo
  notes?: string | null;
  image_url?: string | null;
}

export type TaskCategory = "piscina" | "casa" | "jardim";
export type TaskFrequency = "diaria" | "semanal" | "quinzenal" | "mensal" | "unica";
export type TaskStatus = "pendente" | "concluida" | "atrasada";

export interface Task {
  id: string;
  user_id: string;
  title: string;
  category: TaskCategory;
  frequency: TaskFrequency;
  next_due: string; // date string YYYY-MM-DD
  status: TaskStatus;
  created_at: string;
}

export type ProductCategory =
  | "chlorine"
  | "ph_up"
  | "ph_down"
  | "alkalinity_up"
  | "algaecide"
  | "clarifier"
  | "stabilizer"
  | "hardness_up"
  | "other";

export type ProductUnit = "g" | "kg" | "ml" | "L";

export type DosageEffectType =
  | "ph_delta"
  | "chlorine_ppm"
  | "alkalinity_ppm"
  | "hardness_ppm";

export interface Product {
  id: string;
  user_id: string;
  name: string;
  category: ProductCategory;
  manufacturer: string | null;
  concentration: number | null; // percentual, ex: 90 para 90%
  unit: ProductUnit;
  quantity: number | null; // disponível; null = ilimitado
  expiration_date: string | null; // YYYY-MM-DD
  notes: string | null;
  is_active: boolean;
  created_at: string;
  // Phase 2: custom dosage formula
  dosage_reference_amount: number | null;
  dosage_reference_liters: number | null;
  dosage_effect_value: number | null;
  dosage_effect_type: DosageEffectType | null;
  // Phase 3: financial
  price: number | null;            // package price in BRL
  price_unit: ProductUnit | null;  // unit of package_quantity
  package_quantity: number | null; // quantity per package in price_unit
  // Phase 8: link to a reference product with an exact stoichiometric formula
  catalog_key?: string | null;
}

export interface DosageRecommendation {
  product: string;
  amount: number;
  unit: string;
  action: "add" | "reduce" | "none";
  priority: "urgent" | "soon" | "ok";
  productId?: string; // ID of the user's product when matched; undefined for generic fallbacks
  ruleName?: string;  // name of the matched dosage rule, if any
  // Set when no validated formula/data exists to compute a number (amount is 0).
  // The UI must show this instead of a quantity.
  blockedReason?: string;
  /** Text shown for "reduce" actions (e.g. partial water replacement) */
  note?: string;
  /** Order of application: 1 = alkalinity, 2 = pH, 3 = chlorine, 4 = hardness/CYA */
  step?: number;
  /** How the number was obtained — shown under "Ver cálculo" */
  details?: DosageDetails;
}

export type DosageSource =
  | "manufacturer_rule"
  | "product_formula"
  | "catalog"
  | "concentration"
  | "reference_default";

export interface DosageDetails {
  formula: string;
  source: DosageSource;
  inputs: Record<string, string | number>;
  assumptions: string[];
  warnings: string[];
  sideEffects?: { parameter: string; delta: number; unit: string }[];
  uncertainty?: string;
  ppe?: string[];
  instructions?: string;
  retestAfterHours?: number;
  rangesVersion: string;
  engineVersion: string;
}

export type DosageUsageType =
  | "maintenance"
  | "shock"
  | "low_turbidity"
  | "medium_turbidity"
  | "high_turbidity"
  | "ph_correction"
  | "alkalinity_correction"
  | "clarification"
  | "custom";

export interface ProductDosageRule {
  id: string;
  user_id: string;
  product_id: string;
  name: string;
  usage_type: DosageUsageType;
  amount: number;
  unit: string;
  reference_volume_liters: number;
  condition_label: string | null;
  notes: string | null;
  is_active: boolean;
  created_at: string;
}

export interface ProductApplication {
  id: string;
  user_id: string;
  product_id: string | null;
  product_name: string;
  measurement_id: string | null;
  quantity_used: number;
  unit: string;
  cost: number | null;
  applied_at: string;
  notes: string | null;
  created_at: string;
}
