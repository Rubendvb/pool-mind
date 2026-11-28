-- ============================================================
-- 015 — Dosage rules by reading (manufacturer tables)
--
-- Many labels give the dose as a table of the measured value, e.g. alkalinity
-- increaser: TA 0 → 204 g / 1000 L … TA 70 → 85 g / 1000 L.
-- dose_table holds those points as [{ "reading": 0, "amount": 204 }, …], with
-- amounts per reference_volume_liters in `unit`. When present, the engine
-- interpolates the dose from the current reading (src/lib/chemistry/doseTable.ts);
-- `amount` keeps the largest dose of the table (display/back-compat).
-- Validation of the points (2–30, increasing readings, amount >= 0) is done in
-- Zod before insert; the CHECK below only guards the shape.
-- ============================================================

ALTER TABLE public.product_dosage_rules
  ADD COLUMN IF NOT EXISTS dose_table jsonb;

ALTER TABLE public.product_dosage_rules
  DROP CONSTRAINT IF EXISTS product_dosage_rules_dose_table_shape;

ALTER TABLE public.product_dosage_rules
  ADD CONSTRAINT product_dosage_rules_dose_table_shape CHECK (
    dose_table IS NULL
    OR (
      jsonb_typeof(dose_table) = 'array'
      AND jsonb_array_length(dose_table) BETWEEN 2 AND 30
    )
  );

NOTIFY pgrst, 'reload schema';
