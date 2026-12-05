import type { EquipmentKind, FilterMedia, TreatmentKind, MaintenanceKind } from "@/lib/equipment/catalog";

/** Lining (revestimento). vinil/fibra use the lower hardness range. */
export type PoolType = "vinil" | "fibra" | "alvenaria" | "azulejo" | "pastilha" | "pintura" | "outro";

export type PoolShape = "rectangular" | "square" | "round" | "oval" | "free";

export interface Pool {
  id: string;
  user_id: string;
  /** Organization that owns the pool (migration 017; personal org for B2C) */
  organization_id?: string;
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
  // Fase 13: property (CRM) when the pool belongs to a company
  property_id?: string | null;
  // Fase 15: city for the weather alerts (optional until migration 020 is applied)
  latitude?: number | null;
  longitude?: number | null;
  location_label?: string | null;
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
  /** null = personal task (only its creator), shown in every pool */
  pool_id: string | null;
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
  // Fase 14: company stock (null/absent = personal) and the low-stock threshold
  organization_id?: string | null;
  min_quantity?: number | null;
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
  /** Which parameter this recommendation corrects (set by the engine; used by the treatment plan) */
  effect?: DosageEffect;
  /**
   * True when the dose was computed from a projected value (e.g. pH with the alkalinity
   * expected after step 1): the water must be measured again before applying it.
   */
  requiresRetest?: boolean;
  /** How the number was obtained — shown under "Ver cálculo" */
  details?: DosageDetails;
}

export type DosageEffect =
  | "alkalinity_up"
  | "alkalinity_down"
  | "ph_up"
  | "ph_down"
  | "chlorine"
  | "chlorine_down"
  | "combined_chlorine"
  | "hardness_up"
  | "stabilizer"
  | "stabilizer_down";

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
  /** Manufacturer table: dose per reference volume by measured value. null = fixed `amount`. */
  dose_table?: { reading: number; amount: number }[] | null;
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
  /** Fase 14: the product came from a company's stock */
  company_stock?: boolean;
}

// ─── Phase 10: treatment plans ──────────────────────────────────────────────

export type TreatmentPlanStatus = "active" | "completed" | "cancelled";
export type TreatmentStepStatus = "pending" | "done" | "skipped";

export interface TreatmentPlan {
  id: string;
  user_id: string;
  pool_id: string;
  measurement_id: string | null;
  status: TreatmentPlanStatus;
  engine_version: string;
  ranges_version: string;
  created_at: string;
  finished_at: string | null;
}

export interface TreatmentStep {
  id: string;
  plan_id: string;
  position: number;
  effect: DosageEffect | null;
  action: "add" | "reduce";
  product_name: string;
  product_id: string | null;
  amount: number;
  unit: string;
  blocked_reason: string | null;
  note: string | null;
  wait_minutes: number;
  requires_retest: boolean;
  /** Snapshot of the engine output when the plan was created */
  recommendation: DosageRecommendation;
  status: TreatmentStepStatus;
  finished_at: string | null;
  applied_amount: number | null;
  applied_unit: string | null;
  application_id: string | null;
}

export interface TreatmentPlanWithSteps extends TreatmentPlan {
  steps: TreatmentStep[];
}

// ─── Equipment (migration 016) ──────────────────────────────────────────────

export type {
  EquipmentKind,
  FilterMedia,
  TreatmentKind,
  MaintenanceKind,
} from "@/lib/equipment/catalog";


export interface PoolEquipment {
  id: string;
  user_id: string;
  pool_id: string;
  kind: EquipmentKind;
  name: string;
  brand: string | null;
  model: string | null;
  nominal_flow_m3h: number | null;
  power_cv: number | null;
  hour_meter_offset: number;
  filter_media: FilterMedia | null;
  filter_max_flow_m3h: number | null;
  clean_pressure_kgf: number | null;
  treatment_kind: TreatmentKind | null;
  installed_at: string | null;
  notes: string | null;
  created_at: string;
}

export interface FilterPressureLog {
  id: string;
  equipment_id: string;
  pressure_kgf: number;
  measured_at: string;
  notes: string | null;
}

export interface MaintenanceLog {
  id: string;
  equipment_id: string;
  kind: MaintenanceKind;
  performed_at: string;
  notes: string | null;
}

export interface PumpRuntimeLog {
  id: string;
  equipment_id: string;
  run_date: string;
  hours: number;
  notes: string | null;
}
