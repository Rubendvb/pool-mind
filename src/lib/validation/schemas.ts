import { z } from "zod";
import {
  idSchema,
  optionalDate,
  optionalEnum,
  optionalNumber,
  optionalText,
  requiredNumber,
  requiredText,
  UNITS,
} from "./common";
import { CATALOG_KEYS, getCatalogItem } from "@/lib/chemistry/catalog";

// Enum values mirror the CHECK constraints in supabase/migrations and the unions in src/types.
export const POOL_TYPES = ["vinil", "fibra", "alvenaria"] as const;
export const TASK_CATEGORIES = ["piscina", "casa", "jardim"] as const;
export const TASK_FREQUENCIES = ["diaria", "semanal", "quinzenal", "mensal", "unica"] as const;
export const PRODUCT_CATEGORIES = [
  "chlorine", "ph_up", "ph_down", "alkalinity_up", "algaecide",
  "clarifier", "stabilizer", "hardness_up", "other",
] as const;
export const DOSAGE_EFFECT_TYPES = ["ph_delta", "chlorine_ppm", "alkalinity_ppm", "hardness_ppm"] as const;
export const DOSAGE_USAGE_TYPES = [
  "maintenance", "shock", "low_turbidity", "medium_turbidity", "high_turbidity",
  "ph_correction", "alkalinity_correction", "clarification", "custom",
] as const;

// Upper bound for pool volume (10 million litres) — catches typos like extra zeros.
const MAX_POOL_VOLUME_L = 10_000_000;

// ─── Pools ────────────────────────────────────────────────────────────────

// pools.volume is an integer column → rounded
export const poolVolumeSchema = requiredNumber("Volume da piscina", {
  positive: true,
  max: MAX_POOL_VOLUME_L,
  integer: true,
}).refine((v) => v > 0, { error: "Volume da piscina deve ser maior que zero" });

export const createPoolSchema = z.object({
  name: requiredText("Nome da piscina", 80),
  volume: poolVolumeSchema,
  type: z.enum(POOL_TYPES, { error: "Tipo de piscina inválido" }),
});

// ─── Measurements ─────────────────────────────────────────────────────────

// Allow small clock skew between device and server
const FUTURE_TOLERANCE_MS = 5 * 60 * 1000;

const measuredAt = z
  .preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
    z.iso.datetime({ offset: true, error: "Data da medição inválida" }).optional()
  )
  .refine((v) => v === undefined || new Date(v).getTime() <= Date.now() + FUTURE_TOLERANCE_MS, {
    error: "A data da medição não pode estar no futuro",
  });

// Bounds are physical plausibility limits, not ideal ranges (those live in chemistry.ts).
// alkalinity/hardness are integer columns → rounded.
export const measurementSchema = z.object({
  ph: requiredNumber("pH", { min: 0, max: 14 }),
  chlorine: requiredNumber("Cloro livre", { min: 0, max: 20 }),
  alkalinity: requiredNumber("Alcalinidade", { min: 0, max: 1000, integer: true }),
  hardness: optionalNumber("Dureza", { min: 0, max: 2000, integer: true }),
  total_chlorine: optionalNumber("Cloro total", { min: 0, max: 20 }),
  cya: optionalNumber("Estabilizante (CYA)", { min: 0, max: 500, integer: true }),
  temperature: optionalNumber("Temperatura", { min: -5, max: 50 }),
  notes: optionalText("Observações", 1000),
  measured_at: measuredAt,
});

export const newMeasurementSchema = measurementSchema.extend({
  pool_volume: poolVolumeSchema,
});

// ─── Products ─────────────────────────────────────────────────────────────

export const productSchema = z
  .object({
    name: requiredText("Nome do produto", 100),
    category: z.enum(PRODUCT_CATEGORIES, { error: "Categoria inválida" }),
    unit: z.enum(UNITS, { error: "Unidade inválida" }),
    manufacturer: optionalText("Fabricante", 100),
    concentration: optionalNumber("Concentração", { positive: true, max: 100 }),
    quantity: optionalNumber("Quantidade em estoque", { min: 0 }),
    expiration_date: optionalDate("Validade"),
    notes: optionalText("Observações", 1000),
    dosage_reference_amount: optionalNumber("Quantidade de referência", { positive: true }),
    dosage_reference_liters: optionalNumber("Volume de referência", { positive: true }),
    dosage_effect_value: optionalNumber("Efeito da dosagem", { positive: true }),
    dosage_effect_type: optionalEnum(DOSAGE_EFFECT_TYPES, "Tipo de efeito"),
    price: optionalNumber("Preço", { min: 0 }),
    price_unit: optionalEnum(UNITS, "Unidade da embalagem"),
    package_quantity: optionalNumber("Quantidade da embalagem", { positive: true }),
    catalog_key: optionalEnum(CATALOG_KEYS, "Produto de referência"),
  })
  // The custom dosage formula only works with all three values; a partial
  // formula would be silently ignored by calcDosages.
  .refine(
    (p) => {
      const parts = [p.dosage_reference_amount, p.dosage_reference_liters, p.dosage_effect_value];
      const filled = parts.filter((x) => x !== null).length;
      return filled === 0 || filled === 3;
    },
    { error: "Fórmula de dosagem incompleta: preencha quantidade, volume de referência e efeito" }
  )
  // A reference product must match the product's category (e.g. no chlorine linked to bicarbonate)
  .refine((p) => p.catalog_key === null || getCatalogItem(p.catalog_key)?.category === p.category, {
    error: "O produto de referência não corresponde à categoria escolhida",
  });

export const dosageRuleSchema = z.object({
  name: requiredText("Nome da regra", 80),
  usage_type: z.enum(DOSAGE_USAGE_TYPES, { error: "Tipo de uso inválido" }),
  amount: requiredNumber("Quantidade", { positive: true }),
  unit: z.enum(UNITS, { error: "Unidade inválida" }),
  reference_volume_liters: requiredNumber("Volume de referência", { positive: true }),
  condition_label: optionalText("Condição", 120),
  notes: optionalText("Observações", 500),
});

// ─── Applications ─────────────────────────────────────────────────────────

export const applicationSchema = z.object({
  productId: idSchema,
  quantityUsed: requiredNumber("Quantidade", { positive: true }),
  unit: z.enum(UNITS, { error: "Unidade inválida" }),
  measurementId: idSchema.nullable(),
  notes: optionalText("Observações", 500),
  idempotencyKey: idSchema,
});

// ─── Tasks ────────────────────────────────────────────────────────────────

export const taskSchema = z.object({
  title: requiredText("Título", 120),
  category: z.enum(TASK_CATEGORIES, { error: "Categoria inválida" }),
  frequency: z.enum(TASK_FREQUENCIES, { error: "Frequência inválida" }),
  next_due: z.iso.date({ error: "Data inválida" }),
});

// ─── Auth ─────────────────────────────────────────────────────────────────

const email = z.preprocess(
  (v) => (typeof v === "string" ? v.trim().toLowerCase() : v),
  z.email({ error: "E-mail inválido" })
);

export const signInSchema = z.object({
  email,
  password: z.string({ error: "Informe a senha" }).min(1, { error: "Informe a senha" }),
});

// Supabase Auth default minimum is 6 characters
export const signUpSchema = z.object({
  email,
  password: z
    .string({ error: "Informe a senha" })
    .min(6, { error: "A senha deve ter pelo menos 6 caracteres" })
    .max(72, { error: "A senha deve ter no máximo 72 caracteres" }),
});
