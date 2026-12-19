import { z } from "zod";
import {
  idSchema,
  optionalDate,
  optionalEnum,
  optionalIdSchema,
  optionalNumber,
  optionalText,
  requiredNumber,
  requiredText,
  UNITS,
} from "./common";
import { CATALOG_KEYS, getCatalogItem } from "@/lib/chemistry/catalog";
import { validateDoseTable, type DoseTablePoint } from "@/lib/chemistry/doseTable";
import { calcPoolGeometry, POOL_SHAPES } from "@/lib/calculators/volume";
import {
  EQUIPMENT_KINDS,
  FILTER_MEDIA,
  MAINTENANCE_KINDS,
  PRESSURE_UNITS,
  TASK_PRESET_KEYS,
  TREATMENT_KINDS,
  toKgf,
} from "@/lib/equipment";
import { roundCoordinate } from "@/lib/intelligence/weather";
import { getTodayBrazil } from "@/lib/utils/date";
import { isInviteToken, SHARE_PERMISSIONS } from "@/lib/sharing";
import { BUDGET_STATUSES, MAX_BUDGET_ITEMS, budgetSubtotal } from "@/lib/erp";
import { CHECKLIST_KEYS, fromLocalInput, TEAM_INVITE_ROLES } from "@/lib/fieldService";

// Enum values mirror the CHECK constraints in supabase/migrations and the unions in src/types.
export const POOL_TYPES = ["vinil", "fibra", "alvenaria", "azulejo", "pastilha", "pintura", "outro"] as const;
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

/**
 * Depth at one end. 0 or blank = not informed: a flat pool (no shallow end) is
 * described by a single depth, which the geometry treats as constant.
 */
const depthField = (label: string) =>
  optionalNumber(label, { min: 0, max: 10 }).transform((v) => (v === 0 ? null : v));

const poolFields = z.object({
  name: requiredText("Nome da piscina", 80),
  type: z.enum(POOL_TYPES, { error: "Revestimento inválido" }),
  shape: z.preprocess(
    (v) => (v === undefined || v === null || v === "" ? "free" : v),
    z.enum(POOL_SHAPES, { error: "Formato inválido" })
  ),
  length_m: optionalNumber("Comprimento", { positive: true, max: 100 }),
  width_m: optionalNumber("Largura", { positive: true, max: 100 }),
  diameter_m: optionalNumber("Diâmetro", { positive: true, max: 100 }),
  depth_min_m: depthField("Profundidade mínima"),
  depth_max_m: depthField("Profundidade máxima"),
  volume_adjustment_l: optionalNumber("Ajuste de volume", { min: -1_000_000, max: 1_000_000, integer: true }),
  volume: optionalNumber("Volume da piscina", { positive: true, max: MAX_POOL_VOLUME_L, integer: true }),
  installed_at: optionalDate("Data de instalação"),
});

/**
 * Columns clients may UPDATE on pools through the pool form (column-level GRANT in
 * migration 017; the city has its own grant and schema, see poolLocationSchema).
 * poolSchema's output must stay within this list, or every pool edit fails
 * with "permission denied" (guarded by a test).
 */
export const POOL_UPDATABLE_COLUMNS = [
  "name", "volume", "type", "shape", "length_m", "width_m", "diameter_m",
  "depth_min_m", "depth_max_m", "volume_adjustment_l", "surface_area_m2", "installed_at",
] as const;

/**
 * Pool create/update. For geometric shapes the volume is CALCULATED from the
 * dimensions (server-side, never trusted from the client); for "free" the typed
 * volume is required. Dimensions irrelevant to the shape are cleared.
 */
export const poolSchema = poolFields
  .superRefine((p, ctx) => {
    if (p.shape === "free") {
      if (p.volume === null || p.volume <= 0) {
        ctx.addIssue({ code: "custom", message: "Informe o volume da piscina (litros)" });
      }
      return;
    }
    if (p.depth_min_m !== null && p.depth_max_m !== null && p.depth_min_m > p.depth_max_m) {
      ctx.addIssue({ code: "custom", message: "A profundidade mínima não pode ser maior que a máxima" });
      return;
    }
    const geo = calcPoolGeometry(toGeometryInput(p));
    if (!geo) {
      ctx.addIssue({ code: "custom", message: "Informe as medidas do formato escolhido e ao menos uma profundidade" });
    } else if (geo.volumeLiters > MAX_POOL_VOLUME_L) {
      ctx.addIssue({ code: "custom", message: "Volume calculado muito alto: confira as medidas (em metros)" });
    }
  })
  .transform((p) => {
    const geo = p.shape === "free" ? null : calcPoolGeometry(toGeometryInput(p))!;
    const usesLength = p.shape === "rectangular" || p.shape === "square" || p.shape === "oval";
    const usesWidth = p.shape === "rectangular" || p.shape === "oval";
    return {
      name: p.name,
      type: p.type,
      shape: p.shape,
      length_m: usesLength ? p.length_m : null,
      width_m: usesWidth ? p.width_m : null,
      diameter_m: p.shape === "round" ? p.diameter_m : null,
      depth_min_m: p.shape === "free" ? null : p.depth_min_m,
      depth_max_m: p.shape === "free" ? null : p.depth_max_m,
      volume_adjustment_l: p.shape === "free" ? 0 : (p.volume_adjustment_l ?? 0),
      surface_area_m2: geo?.surfaceAreaM2 ?? null,
      volume: geo ? geo.volumeLiters : p.volume!,
      installed_at: p.installed_at,
    };
  });

function toGeometryInput(p: z.output<typeof poolFields>) {
  return {
    shape: p.shape,
    length: p.length_m,
    width: p.width_m,
    diameter: p.diameter_m,
    depthMin: p.depth_min_m,
    depthMax: p.depth_max_m,
    adjustmentLiters: p.volume_adjustment_l,
  };
}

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
  // Storage path of an already-uploaded photo; ownership is checked in the action
  image_path: optionalText("Foto", 200),
});

/** City search (Fase 15) */
export const citySearchSchema = requiredText("Cidade", 80).refine((v) => v.length >= 2, {
  error: "Digite pelo menos 2 letras da cidade",
});

/**
 * City of the pool, for the weather alerts. Its own update (migration 020), so
 * saving the pool form never touches it. Rounded again here to ~1 km.
 */
export const poolLocationSchema = z
  .object({
    latitude: requiredNumber("Latitude", { min: -90, max: 90 }),
    longitude: requiredNumber("Longitude", { min: -180, max: 180 }),
    label: requiredText("Cidade", 120),
  })
  .transform((v) => ({
    latitude: roundCoordinate(v.latitude),
    longitude: roundCoordinate(v.longitude),
    location_label: v.label,
  }));

// ─── Products ─────────────────────────────────────────────────────────────

// numeric(12,3) columns
const MAX_STOCK = 999_999_999;

/**
 * Columns clients may UPDATE on products (column-level GRANT in migration 019).
 * `quantity` is not here: stock changes only through the stock functions.
 * updateProduct must stay within this list (guarded by a test).
 */
export const PRODUCT_UPDATABLE_COLUMNS = [
  "name", "category", "manufacturer", "concentration", "unit", "expiration_date", "notes", "is_active",
  "dosage_reference_amount", "dosage_reference_liters", "dosage_effect_value", "dosage_effect_type",
  "price", "price_unit", "package_quantity", "catalog_key", "min_quantity", "deleted_at",
] as const;

export const productSchema = z
  .object({
    name: requiredText("Nome do produto", 100),
    category: z.enum(PRODUCT_CATEGORIES, { error: "Categoria inválida" }),
    unit: z.enum(UNITS, { error: "Unidade inválida" }),
    manufacturer: optionalText("Fabricante", 100),
    concentration: optionalNumber("Concentração", { positive: true, max: 100 }),
    quantity: optionalNumber("Quantidade em estoque", { min: 0, max: MAX_STOCK }),
    min_quantity: optionalNumber("Estoque mínimo", { min: 0, max: MAX_STOCK }),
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

/** Product edit: the stock itself (quantity) is not part of the form */
export const productUpdateSchema = productSchema.transform((p) => {
  const { quantity, ...rest } = p;
  void quantity;
  return rest;
});

// Manufacturer table sent as JSON ([{ reading, amount }]); blank/absent → null (fixed amount)
const doseTableField = z
  .preprocess((v) => {
    if (v === null || v === undefined || (typeof v === "string" && v.trim() === "")) return null;
    if (typeof v !== "string") return v;
    try {
      return JSON.parse(v);
    } catch {
      return "invalid";
    }
  }, z.unknown())
  .transform((v, ctx): DoseTablePoint[] | null => {
    if (v === null) return null;
    const points = Array.isArray(v)
      ? v.map((p) => ({ reading: Number(p?.reading), amount: Number(p?.amount) }))
      : [];
    const r = validateDoseTable(points);
    if (!r.ok) {
      ctx.addIssue({ code: "custom", message: Array.isArray(v) ? r.error : "Tabela inválida" });
      return z.NEVER;
    }
    return r.points;
  });

export const dosageRuleSchema = z
  .object({
    name: requiredText("Nome da regra", 80),
    usage_type: z.enum(DOSAGE_USAGE_TYPES, { error: "Tipo de uso inválido" }),
    amount: optionalNumber("Quantidade", { positive: true }),
    unit: z.enum(UNITS, { error: "Unidade inválida" }),
    reference_volume_liters: requiredNumber("Volume de referência", { positive: true }),
    dose_table: doseTableField,
    condition_label: optionalText("Condição", 120),
    notes: optionalText("Observações", 500),
  })
  .transform((r, ctx) => {
    // With a table, `amount` stores its largest dose (display/back-compat; column is NOT NULL)
    const amount = r.dose_table ? Math.max(...r.dose_table.map((p) => p.amount)) : r.amount;
    if (amount === null) {
      ctx.addIssue({ code: "custom", message: "Quantidade é obrigatória" });
      return z.NEVER;
    }
    return { ...r, amount };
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
  /** Blank = personal task (no pool), shown in every pool */
  pool_id: optionalIdSchema,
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
const newPassword = z
  .string({ error: "Informe a senha" })
  .min(6, { error: "A senha deve ter pelo menos 6 caracteres" })
  .max(72, { error: "A senha deve ter no máximo 72 caracteres" });

export const signUpSchema = z.object({ email, password: newPassword });

/** "Esqueci minha senha": only the e-mail */
export const passwordResetRequestSchema = z.object({ email });

/**
 * New password (recovery link or Configurações). Typed once: the form has a
 * "Mostrar senha" switch instead of a confirmation field.
 */
export const newPasswordSchema = z.object({ password: newPassword });

// ─── Push notifications ───────────────────────────────────────────────────

/**
 * Push services of the browsers in use (Chrome/Edge/Opera/Samsung: FCM; Firefox:
 * Mozilla; Safari: Apple; old Edge: WNS). The daily cron POSTs to the stored
 * endpoint, so an arbitrary URL would make the server call any host (SSRF).
 */
const PUSH_HOSTS = ["fcm.googleapis.com", "android.googleapis.com"];
const PUSH_HOST_SUFFIXES = [".push.services.mozilla.com", ".notify.windows.com", ".push.apple.com"];

export function isAllowedPushEndpoint(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.port !== "" || url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  return PUSH_HOSTS.includes(host) || PUSH_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix));
}

const pushEndpoint = z
  .string({ error: "Inscrição inválida" })
  .max(1000, { error: "Inscrição inválida" })
  .refine(isAllowedPushEndpoint, { error: "Serviço de notificação não suportado neste navegador" });

/** base64url keys from PushSubscription.toJSON() */
const pushKey = (max: number) =>
  z.string({ error: "Inscrição inválida" }).regex(/^[A-Za-z0-9_-]+=*$/, { error: "Inscrição inválida" }).max(max);

export const pushSubscriptionSchema = z.object({
  endpoint: pushEndpoint,
  keys: z.object({ p256dh: pushKey(200), auth: pushKey(100) }, { error: "Inscrição inválida" }),
});

export const pushUnsubscribeSchema = z.object({
  endpoint: z.string({ error: "Inscrição inválida" }).min(1).max(1000),
});

// ─── Treatment plans (migration 014) ──────────────────────────────────────

export const STEP_COMPLETION_MODES = ["apply", "done", "skip"] as const;

export const completeStepSchema = z
  .object({
    stepId: idSchema,
    /** apply = debit stock via RPC; done = applied without stock control; skip = not applied */
    mode: z.enum(STEP_COMPLETION_MODES, { error: "Ação inválida" }),
    quantity: optionalNumber("Quantidade", { positive: true }),
    notes: optionalText("Observações", 500),
  })
  .refine((v) => v.mode !== "apply" || v.quantity !== null, {
    error: "Informe a quantidade aplicada",
    path: ["quantity"],
  });

// ─── Equipment (migration 016) ────────────────────────────────────────────

/**
 * Equipment create/update. Specs irrelevant to the kind are cleared, so a pump
 * never carries a filter pressure and vice versa. The clean pressure is typed in
 * any unit and stored in kgf/cm².
 */
export const equipmentSchema = z
  .object({
    kind: z.enum(EQUIPMENT_KINDS, { error: "Tipo de equipamento inválido" }),
    name: requiredText("Nome do equipamento", 80),
    brand: optionalText("Marca", 80),
    model: optionalText("Modelo", 80),
    nominal_flow_m3h: optionalNumber("Vazão nominal", { positive: true, max: 500 }),
    power_cv: optionalNumber("Potência", { positive: true, max: 50 }),
    hour_meter_offset: optionalNumber("Horas acumuladas", { min: 0, max: 200_000 }),
    filter_media: optionalEnum(FILTER_MEDIA, "Elemento filtrante"),
    filter_max_flow_m3h: optionalNumber("Vazão máxima do filtro", { positive: true, max: 500 }),
    clean_pressure: optionalNumber("Pressão de filtro limpo", { min: 0, max: 150 }),
    pressure_unit: z.preprocess(
      (v) => (v === undefined || v === null || v === "" ? "kgf" : v),
      z.enum(PRESSURE_UNITS, { error: "Unidade de pressão inválida" })
    ),
    treatment_kind: optionalEnum(TREATMENT_KINDS, "Tipo de tratamento"),
    installed_at: optionalDate("Data de instalação"),
    notes: optionalText("Observações", 500),
  })
  .transform((e, ctx) => {
    const isPump = e.kind === "pump";
    const isFilter = e.kind === "filter";
    const cleanKgf = isFilter && e.clean_pressure !== null ? toKgf(e.clean_pressure, e.pressure_unit) : null;
    if (cleanKgf !== null && cleanKgf > 10) {
      ctx.addIssue({ code: "custom", message: "Pressão de filtro limpo muito alta: confira o valor e a unidade" });
      return z.NEVER;
    }
    return {
      kind: e.kind,
      name: e.name,
      brand: e.brand,
      model: e.model,
      nominal_flow_m3h: isPump ? e.nominal_flow_m3h : null,
      power_cv: isPump ? e.power_cv : null,
      hour_meter_offset: isPump ? (e.hour_meter_offset ?? 0) : 0,
      filter_media: isFilter ? e.filter_media : null,
      filter_max_flow_m3h: isFilter ? e.filter_max_flow_m3h : null,
      clean_pressure_kgf: cleanKgf,
      treatment_kind: e.kind === "treatment" ? e.treatment_kind : null,
      installed_at: e.installed_at,
      notes: e.notes,
    };
  });

const loggedAt = (label: string) =>
  z
    .preprocess(
      (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
      z.iso.datetime({ offset: true, error: `${label} inválida` }).optional()
    )
    .refine((v) => v === undefined || new Date(v).getTime() <= Date.now() + FUTURE_TOLERANCE_MS, {
      error: `${label} não pode estar no futuro`,
    });

export const pressureLogSchema = z
  .object({
    pressure: requiredNumber("Pressão", { min: 0, max: 150 }),
    pressure_unit: z.preprocess(
      (v) => (v === undefined || v === null || v === "" ? "kgf" : v),
      z.enum(PRESSURE_UNITS, { error: "Unidade de pressão inválida" })
    ),
    measured_at: loggedAt("Data da leitura"),
    notes: optionalText("Observações", 300),
  })
  .transform((p, ctx) => {
    const pressure_kgf = toKgf(p.pressure, p.pressure_unit);
    if (pressure_kgf > 10) {
      ctx.addIssue({ code: "custom", message: "Pressão muito alta: confira o valor e a unidade" });
      return z.NEVER;
    }
    return { pressure_kgf, measured_at: p.measured_at, notes: p.notes };
  });

export const maintenanceLogSchema = z.object({
  kind: z.enum(MAINTENANCE_KINDS, { error: "Tipo de manutenção inválido" }),
  performed_at: loggedAt("Data da manutenção"),
  notes: optionalText("Observações", 300),
});

export const runtimeLogSchema = z.object({
  run_date: z.iso
    .date({ error: "Data inválida" })
    .refine((d) => d <= getTodayBrazil(), { error: "A data não pode estar no futuro" }),
  hours: requiredNumber("Horas de funcionamento", { positive: true, max: 24 }),
  notes: optionalText("Observações", 300),
});

export const equipmentTaskSchema = z.object({
  equipmentId: idSchema,
  preset: z.enum(TASK_PRESET_KEYS, { error: "Tarefa sugerida inválida" }),
});

// ─── Sharing (migration 017) ────────────────────────────────────────────────

export const sharePermissionSchema = z.enum(SHARE_PERMISSIONS, { error: "Permissão inválida" });

export const inviteTokenSchema = z.string().refine(isInviteToken, { error: "Convite inválido" });

// ─── Field service (Fase 13) ──────────────────────────────────────────────

export const businessOrgSchema = z.object({ name: requiredText("Nome da empresa", 120) });

export const teamRoleSchema = z.enum(TEAM_INVITE_ROLES, { error: "Papel inválido" });

const optionalEmail = optionalText("E-mail", 200).refine(
  (v) => v === null || z.email().safeParse(v).success,
  { error: "E-mail inválido" }
);

export const clientSchema = z.object({
  name: requiredText("Nome do cliente", 120),
  phone: optionalText("Telefone", 40),
  email: optionalEmail,
  document: optionalText("CPF/CNPJ", 40),
  notes: optionalText("Observações", 2000),
});

export const propertySchema = z.object({
  label: requiredText("Nome do imóvel", 120),
  address: optionalText("Endereço", 300),
  notes: optionalText("Observações", 2000),
});

export const visitScheduleSchema = z.object({
  pool_id: idSchema,
  technician_id: z.preprocess((v) => (v === "" || v === null ? undefined : v), idSchema.optional()).transform((v) => v ?? null),
  // <input type="datetime-local"> in Brazilian time
  scheduled_for: z
    .string({ error: "Informe data e hora" })
    .transform((v, ctx) => {
      const iso = fromLocalInput(v);
      if (!iso) {
        ctx.addIssue({ code: "custom", message: "Data e hora inválidas" });
        return z.NEVER;
      }
      return iso;
    }),
  notes: optionalText("Observações", 4000),
});

const visitMeasurementValues = measurementSchema.pick({
  ph: true,
  chlorine: true,
  alkalinity: true,
  hardness: true,
  total_chlorine: true,
  cya: true,
  temperature: true,
});

// Events are generated on the device; `at` may be in the past (offline) but not
// far in the future (clock skew tolerance: 10 min)
const eventBase = {
  id: idSchema,
  visitId: idSchema,
  at: z.iso
    .datetime({ offset: true, error: "Data do evento inválida" })
    .refine((v) => new Date(v).getTime() <= Date.now() + 10 * 60_000, { error: "Data do evento no futuro" }),
};

export const visitEventSchema = z.discriminatedUnion("type", [
  z.object({ ...eventBase, type: z.literal("check_in") }),
  z.object({ ...eventBase, type: z.literal("check_out") }),
  z.object({ ...eventBase, type: z.literal("measurement"), role: z.enum(["before", "after"]), values: visitMeasurementValues }),
  z.object({ ...eventBase, type: z.literal("checklist"), items: z.array(z.enum(CHECKLIST_KEYS)).max(30) }),
  z.object({ ...eventBase, type: z.literal("notes"), text: z.string().max(4000, { error: "Observações: no máximo 4000 caracteres" }) }),
]);

export const visitSyncSchema = z.object({
  events: z.array(z.unknown()).min(1).max(50, { error: "Envie no máximo 50 eventos por vez" }),
});

// ─── ERP (Fase 14, migration 019) ───────────────────────────────────────────

const MAX_MONEY = 9_999_999;
const optionalMoney = (label: string) => optionalNumber(label, { min: 0, max: MAX_MONEY });

const requiredDate = (label: string) => z.iso.date({ error: `${label}: informe uma data válida` });

export const stockEntrySchema = z.object({
  quantity: requiredNumber("Quantidade", { positive: true, max: MAX_STOCK }),
  unit: z.enum(UNITS, { error: "Unidade inválida" }),
  lot_code: optionalText("Lote", 60),
  expires_at: optionalDate("Validade"),
  total_cost: optionalMoney("Valor pago"),
  idempotency_key: idSchema,
});

export const lotAdjustSchema = z.object({
  counted: requiredNumber("Quantidade contada", { min: 0, max: MAX_STOCK }),
  reason: requiredText("Motivo", 200),
});

export const lotLabelSchema = z.object({
  lot_code: optionalText("Lote", 60),
  expires_at: optionalDate("Validade"),
});

export const contractSchema = z
  .object({
    description: requiredText("Descrição", 200),
    monthly_price: requiredNumber("Valor mensal", { positive: true, max: MAX_MONEY }),
    starts_on: requiredDate("Início"),
    ends_on: optionalDate("Término"),
  })
  .refine((c) => c.ends_on === null || c.ends_on >= c.starts_on, {
    error: "O término não pode ser antes do início",
  });

export const costSettingsSchema = z.object({
  labor_cost_per_hour: optionalMoney("Custo da hora"),
  visit_fixed_cost: optionalMoney("Custo fixo por atendimento"),
});

export const visitFinancialsSchema = z.object({
  price: optionalMoney("Preço cobrado"),
  labor_cost_per_hour: optionalMoney("Custo da hora"),
  fixed_cost: optionalMoney("Custo fixo"),
  other_cost: optionalMoney("Outros custos").transform((v) => v ?? 0),
  notes: optionalText("Observações", 1000),
});

export const budgetStatusSchema = z.enum(BUDGET_STATUSES, { error: "Situação inválida" });

export const budgetSchema = z
  .object({
    title: requiredText("Título", 120),
    valid_until: optionalDate("Validade"),
    notes: optionalText("Observações", 2000),
    discount: optionalMoney("Desconto").transform((v) => v ?? 0),
    items: z
      .array(
        z.object({
          kind: z.enum(["service", "product"], { error: "Tipo de item inválido" }),
          description: requiredText("Descrição do item", 200),
          quantity: requiredNumber("Quantidade do item", { min: 0.001, max: 999_999 }),
          unit_price: requiredNumber("Preço do item", { min: 0, max: MAX_MONEY }),
        }),
        { error: "Itens inválidos" }
      )
      .min(1, { error: "Adicione pelo menos um item" })
      .max(MAX_BUDGET_ITEMS, { error: `No máximo ${MAX_BUDGET_ITEMS} itens` }),
  })
  .refine((b) => b.discount <= budgetSubtotal(b.items), {
    error: "O desconto não pode ser maior que o total dos itens",
  })
  .refine((b) => budgetSubtotal(b.items) <= 999_999_999, { error: "Total do orçamento muito alto" });
