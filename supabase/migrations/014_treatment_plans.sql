-- ============================================================
-- 014 — Treatment plans (Fase 10)
--
-- 1. treatment_plans: a plan generated on the server from one measurement
--    (motor químico v2). At most one active plan per pool.
-- 2. treatment_steps: snapshot of each recommendation (dose, formula, versions)
--    plus execution state. The release rule (intervals, acid → chlorine safety
--    interval, re-measurement) lives in src/lib/treatment/plan.ts and is enforced
--    by the Server Action before anything is recorded.
-- 3. Ownership is checked against the pool (not only user_id = auth.uid()), so a
--    client can't attach a plan to someone else's pool, measurement or product.
-- 4. Clients may only update execution columns (column-level grants): the
--    calculated dose and the snapshot are immutable. No DELETE policy — plans are
--    history; they go away only when the pool is deleted (ON DELETE CASCADE).
-- 5. Applications made from a step reuse apply_product_usage with
--    idempotency_key = step id (a retry never debits stock twice).
-- ============================================================

-- 1. Plans -------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.treatment_plans (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid        NOT NULL REFERENCES auth.users ON DELETE CASCADE,
  pool_id         uuid        NOT NULL REFERENCES public.pools(id) ON DELETE CASCADE,
  measurement_id  uuid        REFERENCES public.measurements(id) ON DELETE SET NULL,
  status          text        NOT NULL DEFAULT 'active'
                              CHECK (status IN ('active', 'completed', 'cancelled')),
  engine_version  text        NOT NULL,
  ranges_version  text        NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  finished_at     timestamptz,
  CHECK ((status = 'active') = (finished_at IS NULL))
);

-- One active plan per pool (a double submit fails with unique_violation)
CREATE UNIQUE INDEX IF NOT EXISTS treatment_plans_one_active_idx
  ON public.treatment_plans (pool_id) WHERE status = 'active';

CREATE INDEX IF NOT EXISTS treatment_plans_pool_created_idx
  ON public.treatment_plans (pool_id, created_at DESC);

ALTER TABLE public.treatment_plans ENABLE ROW LEVEL SECURITY;

CREATE POLICY "treatment_plans_select_own"
  ON public.treatment_plans FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "treatment_plans_insert_own"
  ON public.treatment_plans FOR INSERT
  WITH CHECK (
    auth.uid() = user_id
    AND status = 'active'
    AND EXISTS (SELECT 1 FROM public.pools p WHERE p.id = pool_id AND p.user_id = auth.uid())
    AND (
      measurement_id IS NULL
      OR EXISTS (SELECT 1 FROM public.measurements m WHERE m.id = measurement_id AND m.pool_id = treatment_plans.pool_id)
    )
  );

CREATE POLICY "treatment_plans_update_own"
  ON public.treatment_plans FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

REVOKE UPDATE ON public.treatment_plans FROM authenticated, anon;
GRANT UPDATE (status, finished_at) ON public.treatment_plans TO authenticated;

-- 2. Steps -------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.treatment_steps (
  id               uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id          uuid          NOT NULL REFERENCES public.treatment_plans(id) ON DELETE CASCADE,
  position         smallint      NOT NULL CHECK (position > 0),
  effect           text,
  action           text          NOT NULL CHECK (action IN ('add', 'reduce')),
  product_name     text          NOT NULL,
  product_id       uuid          REFERENCES public.products(id) ON DELETE SET NULL,
  amount           numeric(12,3) NOT NULL DEFAULT 0 CHECK (amount >= 0),
  unit             text          NOT NULL DEFAULT '',
  blocked_reason   text,
  note             text,
  wait_minutes     integer       NOT NULL DEFAULT 0 CHECK (wait_minutes >= 0),
  requires_retest  boolean       NOT NULL DEFAULT false,
  recommendation   jsonb         NOT NULL,
  status           text          NOT NULL DEFAULT 'pending'
                                 CHECK (status IN ('pending', 'done', 'skipped')),
  finished_at      timestamptz,
  applied_amount   numeric(12,3) CHECK (applied_amount IS NULL OR applied_amount > 0),
  applied_unit     text,
  application_id   uuid          REFERENCES public.product_applications(id) ON DELETE SET NULL,
  UNIQUE (plan_id, position),
  CHECK ((status = 'pending') = (finished_at IS NULL))
);

CREATE INDEX IF NOT EXISTS treatment_steps_plan_idx ON public.treatment_steps (plan_id, position);

ALTER TABLE public.treatment_steps ENABLE ROW LEVEL SECURITY;

CREATE POLICY "treatment_steps_select_own"
  ON public.treatment_steps FOR SELECT
  USING (EXISTS (
    SELECT 1 FROM public.treatment_plans tp
    WHERE tp.id = plan_id AND tp.user_id = auth.uid()
  ));

CREATE POLICY "treatment_steps_insert_own"
  ON public.treatment_steps FOR INSERT
  WITH CHECK (
    status = 'pending'
    AND EXISTS (
      SELECT 1 FROM public.treatment_plans tp
      WHERE tp.id = plan_id AND tp.user_id = auth.uid() AND tp.status = 'active'
    )
    AND (
      product_id IS NULL
      OR EXISTS (SELECT 1 FROM public.products pr WHERE pr.id = product_id AND pr.user_id = auth.uid())
    )
  );

-- Steps of finished plans are frozen
CREATE POLICY "treatment_steps_update_own"
  ON public.treatment_steps FOR UPDATE
  USING (EXISTS (
    SELECT 1 FROM public.treatment_plans tp
    WHERE tp.id = plan_id AND tp.user_id = auth.uid() AND tp.status = 'active'
  ))
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.treatment_plans tp
      WHERE tp.id = plan_id AND tp.user_id = auth.uid() AND tp.status = 'active'
    )
    AND (
      application_id IS NULL
      OR EXISTS (SELECT 1 FROM public.product_applications pa WHERE pa.id = application_id AND pa.user_id = auth.uid())
    )
  );

REVOKE UPDATE ON public.treatment_steps FROM authenticated, anon;
GRANT UPDATE (status, finished_at, applied_amount, applied_unit, application_id)
  ON public.treatment_steps TO authenticated;
