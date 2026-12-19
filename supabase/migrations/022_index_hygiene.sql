-- ============================================================
-- 022 — Index hygiene (no table, column, row or policy changes)
--
-- 1. Duplicate indexes removed. Each one has a twin with the same table,
--    columns, order and predicate, which stays; every write paid for both.
--      measurements_measured_at_idx  = measurements_pool_id_measured_at_idx
--      tasks_next_due_idx            = tasks_user_id_next_due_idx
--      treatment_steps_plan_idx      = treatment_steps_plan_id_position_key (unique)
--    Dropped only if the twin exists with the same definition in this
--    database, so a database that differs from the migrations keeps its index.
-- 2. Indexes for foreign keys checked on every measurement delete. Deleting a
--    pool deletes its measurements (cascade); for each one Postgres sets
--    service_visits.before/after_measurement_id and treatment_plans.measurement_id
--    to NULL, which was a full scan of those tables per measurement. Partial
--    (NOT NULL): the lookup `col = $1` never matches NULL.
--
-- Left out on purpose: foreign keys to auth.users (only checked when an account
-- is deleted, rare) and to rows that are never deleted (inventory lots,
-- applications: append-only).
--
-- Safe to run more than once. Builds take a short write lock on each table.
-- Rollback: see the end of this file.
-- ============================================================

DO $$
DECLARE
  pair record;
BEGIN
  FOR pair IN
    SELECT * FROM (VALUES
      ('measurements_measured_at_idx', 'measurements_pool_id_measured_at_idx'),
      ('tasks_next_due_idx', 'tasks_user_id_next_due_idx'),
      ('treatment_steps_plan_idx', 'treatment_steps_plan_id_position_key')
    ) AS v(drop_name, keep_name)
  LOOP
    IF EXISTS (
      SELECT 1
        FROM pg_index d
        JOIN pg_index k ON k.indrelid = d.indrelid
       WHERE d.indexrelid = to_regclass('public.' || pair.drop_name)
         AND k.indexrelid = to_regclass('public.' || pair.keep_name)
         AND k.indkey = d.indkey
         AND k.indclass = d.indclass
         AND k.indoption = d.indoption
         AND coalesce(pg_get_expr(k.indpred, k.indrelid), '') = coalesce(pg_get_expr(d.indpred, d.indrelid), '')
         AND coalesce(pg_get_expr(k.indexprs, k.indrelid), '') = coalesce(pg_get_expr(d.indexprs, d.indrelid), '')
    ) THEN
      EXECUTE format('DROP INDEX public.%I', pair.drop_name);
    END IF;
  END LOOP;
END
$$;

CREATE INDEX IF NOT EXISTS service_visits_before_measurement_idx
  ON public.service_visits (before_measurement_id) WHERE before_measurement_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS service_visits_after_measurement_idx
  ON public.service_visits (after_measurement_id) WHERE after_measurement_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS treatment_plans_measurement_idx
  ON public.treatment_plans (measurement_id) WHERE measurement_id IS NOT NULL;

-- ------------------------------------------------------------
-- Rollback (run by hand in the SQL Editor; no data is involved):
--
-- DROP INDEX IF EXISTS public.service_visits_before_measurement_idx;
-- DROP INDEX IF EXISTS public.service_visits_after_measurement_idx;
-- DROP INDEX IF EXISTS public.treatment_plans_measurement_idx;
-- CREATE INDEX IF NOT EXISTS measurements_measured_at_idx ON public.measurements (pool_id, measured_at DESC);
-- CREATE INDEX IF NOT EXISTS tasks_next_due_idx ON public.tasks (user_id, next_due);
-- CREATE INDEX IF NOT EXISTS treatment_steps_plan_idx ON public.treatment_steps (plan_id, position);
-- ------------------------------------------------------------
