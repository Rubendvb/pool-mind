-- ============================================================
-- 016 — Equipment and hydraulics (Fase 11)
--
-- 1. pool_equipment: pump, filter, selector valve, treatment system, heater…
--    Only the specs the calculators need are columns (pump nominal flow, filter
--    rated max flow and clean pressure); everything else is free text.
-- 2. filter_pressure_logs: manometer readings, always stored in kgf/cm²
--    (the form converts bar/psi before insert).
-- 3. equipment_maintenance_logs: backwash, rinse, cartridge cleaning, media
--    change, pump basket cleaning, service. One table instead of
--    backwash_logs because cartridge filters are cleaned, not backwashed.
-- 4. pump_runtime_logs: hours the pump ran on a given day (one row per day).
--    Accumulated hours = pool_equipment.hour_meter_offset + sum(hours), summed
--    by the view pump_runtime_totals.
-- 5. Ownership is checked through the pool (as in 014), not only
--    user_id = auth.uid(): a client can't attach equipment to someone else's
--    pool, nor a log to someone else's equipment. Logs also check the
--    equipment kind (pressure → filter, runtime → pump).
-- 6. Logs are append-only history: SELECT/INSERT/DELETE, no UPDATE (a typo
--    is fixed by deleting the entry and logging again).
-- Tasks tied to equipment are plain recurring tasks created from presets in
-- the app (no tasks schema change).
-- ============================================================

-- 1. Equipment ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.pool_equipment (
  id                  uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             uuid          NOT NULL REFERENCES auth.users ON DELETE CASCADE,
  pool_id             uuid          NOT NULL REFERENCES public.pools(id) ON DELETE CASCADE,
  kind                text          NOT NULL
                                    CHECK (kind IN ('pump', 'filter', 'valve', 'treatment', 'heater', 'other')),
  name                text          NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  brand               text,
  model               text,
  -- pump
  nominal_flow_m3h    numeric(8,2)  CHECK (nominal_flow_m3h IS NULL OR nominal_flow_m3h > 0),
  power_cv            numeric(5,2)  CHECK (power_cv IS NULL OR power_cv > 0),
  hour_meter_offset   numeric(10,1) NOT NULL DEFAULT 0 CHECK (hour_meter_offset >= 0),
  -- filter
  filter_media        text          CHECK (filter_media IS NULL OR filter_media IN
                                      ('areia', 'vidro', 'zeolita', 'cartucho', 'diatomacea', 'outro')),
  filter_max_flow_m3h numeric(8,2)  CHECK (filter_max_flow_m3h IS NULL OR filter_max_flow_m3h > 0),
  clean_pressure_kgf  numeric(4,2)  CHECK (clean_pressure_kgf IS NULL OR clean_pressure_kgf BETWEEN 0 AND 10),
  -- treatment system
  treatment_kind      text          CHECK (treatment_kind IS NULL OR treatment_kind IN
                                      ('clorador_pastilha', 'gerador_sal', 'ozonio', 'uv', 'ionizador', 'outro')),
  installed_at        date,
  notes               text,
  created_at          timestamptz   NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS pool_equipment_pool_idx ON public.pool_equipment (pool_id, created_at);

ALTER TABLE public.pool_equipment ENABLE ROW LEVEL SECURITY;

CREATE POLICY "pool_equipment_select_own"
  ON public.pool_equipment FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "pool_equipment_insert_own"
  ON public.pool_equipment FOR INSERT
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (SELECT 1 FROM public.pools p WHERE p.id = pool_id AND p.user_id = auth.uid())
  );

CREATE POLICY "pool_equipment_update_own"
  ON public.pool_equipment FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (SELECT 1 FROM public.pools p WHERE p.id = pool_id AND p.user_id = auth.uid())
  );

CREATE POLICY "pool_equipment_delete_own"
  ON public.pool_equipment FOR DELETE
  USING (auth.uid() = user_id);

-- Ownership/kind can't change after creation (logs depend on the kind)
REVOKE UPDATE ON public.pool_equipment FROM authenticated, anon;
GRANT UPDATE (name, brand, model, nominal_flow_m3h, power_cv, hour_meter_offset, filter_media,
              filter_max_flow_m3h, clean_pressure_kgf, treatment_kind, installed_at, notes)
  ON public.pool_equipment TO authenticated;

-- 2. Filter pressure ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.filter_pressure_logs (
  id            uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid         NOT NULL REFERENCES auth.users ON DELETE CASCADE,
  equipment_id  uuid         NOT NULL REFERENCES public.pool_equipment(id) ON DELETE CASCADE,
  pressure_kgf  numeric(4,2) NOT NULL CHECK (pressure_kgf BETWEEN 0 AND 10),
  measured_at   timestamptz  NOT NULL DEFAULT now(),
  notes         text,
  created_at    timestamptz  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS filter_pressure_logs_equipment_idx
  ON public.filter_pressure_logs (equipment_id, measured_at DESC);

ALTER TABLE public.filter_pressure_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "filter_pressure_logs_select_own"
  ON public.filter_pressure_logs FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "filter_pressure_logs_insert_own"
  ON public.filter_pressure_logs FOR INSERT
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.pool_equipment e
      JOIN public.pools p ON p.id = e.pool_id
      WHERE e.id = equipment_id AND e.kind = 'filter' AND p.user_id = auth.uid()
    )
  );

CREATE POLICY "filter_pressure_logs_delete_own"
  ON public.filter_pressure_logs FOR DELETE
  USING (auth.uid() = user_id);

-- 3. Maintenance ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.equipment_maintenance_logs (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid        NOT NULL REFERENCES auth.users ON DELETE CASCADE,
  equipment_id  uuid        NOT NULL REFERENCES public.pool_equipment(id) ON DELETE CASCADE,
  kind          text        NOT NULL CHECK (kind IN
                              ('backwash', 'rinse', 'cartridge_clean', 'media_change', 'basket_clean', 'service', 'other')),
  performed_at  timestamptz NOT NULL DEFAULT now(),
  notes         text,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS equipment_maintenance_logs_equipment_idx
  ON public.equipment_maintenance_logs (equipment_id, performed_at DESC);

ALTER TABLE public.equipment_maintenance_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "equipment_maintenance_logs_select_own"
  ON public.equipment_maintenance_logs FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "equipment_maintenance_logs_insert_own"
  ON public.equipment_maintenance_logs FOR INSERT
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.pool_equipment e
      JOIN public.pools p ON p.id = e.pool_id
      WHERE e.id = equipment_id AND p.user_id = auth.uid()
    )
  );

CREATE POLICY "equipment_maintenance_logs_delete_own"
  ON public.equipment_maintenance_logs FOR DELETE
  USING (auth.uid() = user_id);

-- 4. Pump runtime ---------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.pump_runtime_logs (
  id            uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid         NOT NULL REFERENCES auth.users ON DELETE CASCADE,
  equipment_id  uuid         NOT NULL REFERENCES public.pool_equipment(id) ON DELETE CASCADE,
  run_date      date         NOT NULL,
  hours         numeric(4,2) NOT NULL CHECK (hours > 0 AND hours <= 24),
  notes         text,
  created_at    timestamptz  NOT NULL DEFAULT now(),
  UNIQUE (equipment_id, run_date)
);

CREATE INDEX IF NOT EXISTS pump_runtime_logs_equipment_idx
  ON public.pump_runtime_logs (equipment_id, run_date DESC);

ALTER TABLE public.pump_runtime_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "pump_runtime_logs_select_own"
  ON public.pump_runtime_logs FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "pump_runtime_logs_insert_own"
  ON public.pump_runtime_logs FOR INSERT
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.pool_equipment e
      JOIN public.pools p ON p.id = e.pool_id
      WHERE e.id = equipment_id AND e.kind = 'pump' AND p.user_id = auth.uid()
    )
  );

CREATE POLICY "pump_runtime_logs_delete_own"
  ON public.pump_runtime_logs FOR DELETE
  USING (auth.uid() = user_id);

REVOKE UPDATE ON public.filter_pressure_logs, public.equipment_maintenance_logs, public.pump_runtime_logs
  FROM authenticated, anon;

-- 5. Accumulated pump hours, summed in the database: reading every log row
--    would be silently truncated by the API max-rows limit. security_invoker
--    makes the view respect the caller's RLS on pump_runtime_logs.
CREATE OR REPLACE VIEW public.pump_runtime_totals WITH (security_invoker = true) AS
  SELECT equipment_id, sum(hours)::numeric(12,2) AS logged_hours, count(*)::integer AS days
  FROM public.pump_runtime_logs
  GROUP BY equipment_id;

GRANT SELECT ON public.pump_runtime_totals TO authenticated;

NOTIFY pgrst, 'reload schema';
