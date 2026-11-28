-- ============================================================
-- 012 — Measurements v2 + link products to the reference catalog
--
-- 1. Optional parameters on measurements: total chlorine (combined chlorine is
--    derived in the app as total − free), stabiliser (cyanuric acid) and temperature.
-- 2. products.catalog_key links a user's product to a reference product with an
--    exact stoichiometric formula (catalog lives in src/lib/chemistry/catalog.ts).
--
-- All columns are nullable — existing rows and clients keep working.
-- ============================================================

ALTER TABLE public.measurements
  ADD COLUMN IF NOT EXISTS total_chlorine numeric(5,2)
    CHECK (total_chlorine IS NULL OR total_chlorine >= 0),
  ADD COLUMN IF NOT EXISTS cya integer
    CHECK (cya IS NULL OR cya BETWEEN 0 AND 500),
  ADD COLUMN IF NOT EXISTS temperature numeric(4,1)
    CHECK (temperature IS NULL OR temperature BETWEEN -5 AND 50);

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS catalog_key text;
