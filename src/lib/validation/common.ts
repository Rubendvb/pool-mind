import { z } from "zod";

// ─── Result helpers ─────────────────────────────────────────────────────────

export type Parsed<T> = { ok: true; data: T } | { ok: false; error: string };

// Validates `input` and returns the first issue as a user-facing message (pt-BR).
// Server Actions return `{ error }` to the UI, so a single readable message is enough.
export function parse<S extends z.ZodType>(schema: S, input: unknown): Parsed<z.output<S>> {
  const result = schema.safeParse(input);
  if (result.success) return { ok: true, data: result.data };
  return { ok: false, error: result.error.issues[0]?.message ?? "Dados inválidos" };
}

export function parseForm<S extends z.ZodType>(schema: S, formData: FormData): Parsed<z.output<S>> {
  return parse(schema, Object.fromEntries(formData));
}

// ─── Field builders ─────────────────────────────────────────────────────────
// FormData values are always strings ("" for empty inputs) and direct action
// arguments may be null, so every builder first normalises blank/null to `undefined`.

const blankToUndefined = (v: unknown) =>
  v === null || (typeof v === "string" && v.trim() === "") ? undefined : v;

interface NumberOpts {
  min?: number;
  max?: number;
  /** min is exclusive (value must be > min) */
  positive?: boolean;
  /** round to an integer (for integer DB columns) */
  integer?: boolean;
}

function numberSchema(label: string, { min, max, positive, integer }: NumberOpts) {
  let s = z.number({ error: `${label}: informe um número válido` });
  if (positive) s = s.gt(0, { error: `${label} deve ser maior que zero` });
  if (min !== undefined) s = s.gte(min, { error: `${label} deve ser no mínimo ${min}` });
  if (max !== undefined) s = s.lte(max, { error: `${label} deve ser no máximo ${max}` });
  return integer ? s.transform((n) => Math.round(n)) : s;
}

const toNumber = (v: unknown) => {
  const b = blankToUndefined(v);
  if (b === undefined) return undefined;
  return typeof b === "string" ? Number(b.replace(",", ".")) : b;
};

/** Required number from a form field or a plain number argument. */
export function requiredNumber(label: string, opts: NumberOpts = {}) {
  return z.preprocess(toNumber, numberSchema(label, opts));
}

/** Optional number: blank/absent → null. */
export function optionalNumber(label: string, opts: NumberOpts = {}) {
  return z.preprocess(toNumber, numberSchema(label, opts).optional()).transform((v) => v ?? null);
}

/** Required trimmed text. */
export function requiredText(label: string, max = 200) {
  return z.preprocess(
    (v) => (typeof v === "string" ? v.trim() : v),
    z
      .string({ error: `${label} é obrigatório` })
      .min(1, { error: `${label} é obrigatório` })
      .max(max, { error: `${label} deve ter no máximo ${max} caracteres` })
  );
}

/** Optional trimmed text: blank/absent → null. */
export function optionalText(label: string, max = 1000) {
  return z
    .preprocess(
      (v) => blankToUndefined(typeof v === "string" ? v.trim() : v),
      z.string().max(max, { error: `${label} deve ter no máximo ${max} caracteres` }).optional()
    )
    .transform((v) => v ?? null);
}

/** Optional enum value: blank/absent → null. */
export function optionalEnum<const T extends readonly [string, ...string[]]>(values: T, label: string) {
  return z
    .preprocess(blankToUndefined, z.enum(values, { error: `${label} inválido` }).optional())
    .transform((v) => v ?? null);
}

/** Optional calendar date (YYYY-MM-DD): blank/absent → null. */
export function optionalDate(label: string) {
  return z
    .preprocess(blankToUndefined, z.iso.date({ error: `${label}: data inválida` }).optional())
    .transform((v) => v ?? null);
}

export const idSchema = z.uuid({ error: "Identificador inválido" });

/** Optional id: blank/absent → null */
export const optionalIdSchema = z.preprocess(blankToUndefined, idSchema.optional()).transform((v) => v ?? null);

export const UNITS = ["g", "kg", "ml", "L"] as const;
