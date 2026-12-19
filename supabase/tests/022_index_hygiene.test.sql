-- ============================================================
-- Tests for 022_index_hygiene. Plain SQL: any failure raises.
-- Run with `npm run test:sql` (all migrations applied first).
-- ============================================================

CREATE SCHEMA IF NOT EXISTS tests;

-- Index definition, or NULL when it doesn't exist
CREATE OR REPLACE FUNCTION tests.indexdef(p_name text) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT pg_get_indexdef(to_regclass('public.' || p_name));
$$;

-- 1. Duplicates gone, their twins (same definition) kept ---------------------------
DO $$
BEGIN
  IF tests.indexdef('measurements_measured_at_idx') IS NOT NULL
     OR tests.indexdef('tasks_next_due_idx') IS NOT NULL
     OR tests.indexdef('treatment_steps_plan_idx') IS NOT NULL THEN
    RAISE EXCEPTION '[duplicates] a duplicate index is still there';
  END IF;
  IF tests.indexdef('measurements_pool_id_measured_at_idx') NOT LIKE '%(pool_id, measured_at DESC)'
     OR tests.indexdef('tasks_user_id_next_due_idx') NOT LIKE '%(user_id, next_due)'
     OR tests.indexdef('treatment_steps_plan_id_position_key') NOT LIKE 'CREATE UNIQUE INDEX%(plan_id, "position")' THEN
    RAISE EXCEPTION '[duplicates] the index kept is missing or changed';
  END IF;
END
$$;

-- No two indexes left with the same table, columns, order and predicate
DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM (
    SELECT 1
      FROM pg_index ix
      JOIN pg_class t ON t.oid = ix.indrelid
      JOIN pg_namespace s ON s.oid = t.relnamespace
     WHERE s.nspname = 'public'
     GROUP BY ix.indrelid, ix.indkey::text, ix.indclass::text, ix.indoption::text,
              coalesce(pg_get_expr(ix.indpred, ix.indrelid), ''), coalesce(pg_get_expr(ix.indexprs, ix.indrelid), '')
    HAVING count(*) > 1
  ) d;
  IF n > 0 THEN
    RAISE EXCEPTION '[duplicates] % group(s) of identical indexes', n;
  END IF;
END
$$;

-- 2. New partial indexes ---------------------------------------------------------
DO $$
BEGIN
  IF tests.indexdef('service_visits_before_measurement_idx') NOT LIKE '%(before_measurement_id) WHERE (before_measurement_id IS NOT NULL)'
     OR tests.indexdef('service_visits_after_measurement_idx') NOT LIKE '%(after_measurement_id) WHERE (after_measurement_id IS NOT NULL)'
     OR tests.indexdef('treatment_plans_measurement_idx') NOT LIKE '%(measurement_id) WHERE (measurement_id IS NOT NULL)' THEN
    RAISE EXCEPTION '[fk indexes] missing or different: %, %, %',
      tests.indexdef('service_visits_before_measurement_idx'),
      tests.indexdef('service_visits_after_measurement_idx'),
      tests.indexdef('treatment_plans_measurement_idx');
  END IF;
END
$$;

-- The foreign key check looks rows up with a parameter (generic plan): the partial
-- index must serve `col = $1` (a strict operator implies NOT NULL)
SET enable_seqscan = off;
SET plan_cache_mode = force_generic_plan;
PREPARE tests_fk_visit(uuid) AS SELECT 1 FROM public.service_visits WHERE before_measurement_id = $1;
PREPARE tests_fk_visit_after(uuid) AS SELECT 1 FROM public.service_visits WHERE after_measurement_id = $1;
PREPARE tests_fk_plan(uuid) AS SELECT 1 FROM public.treatment_plans WHERE measurement_id = $1;

CREATE OR REPLACE FUNCTION tests.plan_uses(p_explain text, p_index text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  line text;
  plan text := '';
BEGIN
  FOR line IN EXECUTE p_explain LOOP
    plan := plan || line || E'\n';
  END LOOP;
  IF position(p_index IN plan) = 0 THEN
    RAISE EXCEPTION '[plan] % does not use %: %', p_explain, p_index, plan;
  END IF;
END;
$$;

SELECT tests.plan_uses($q$EXPLAIN EXECUTE tests_fk_visit('00000000-0000-0000-0000-000000000001')$q$, 'service_visits_before_measurement_idx');
SELECT tests.plan_uses($q$EXPLAIN EXECUTE tests_fk_visit_after('00000000-0000-0000-0000-000000000001')$q$, 'service_visits_after_measurement_idx');
SELECT tests.plan_uses($q$EXPLAIN EXECUTE tests_fk_plan('00000000-0000-0000-0000-000000000001')$q$, 'treatment_plans_measurement_idx');

RESET enable_seqscan;
RESET plan_cache_mode;

-- 3. Behaviour unchanged: deleting a measurement still clears the plan's link -------
INSERT INTO auth.users (id, email) VALUES ('00000000-0000-0000-0000-0000000022a1', 'idx@test.dev');
INSERT INTO public.pools (id, user_id, name, volume, type)
VALUES ('00000000-0000-0000-0000-0000000022b1', '00000000-0000-0000-0000-0000000022a1', 'P', 30000, 'vinil');
INSERT INTO public.measurements (id, pool_id, ph, chlorine, alkalinity)
VALUES ('00000000-0000-0000-0000-0000000022c1', '00000000-0000-0000-0000-0000000022b1', 7.6, 1, 90);
INSERT INTO public.treatment_plans (user_id, pool_id, measurement_id, engine_version, ranges_version)
VALUES ('00000000-0000-0000-0000-0000000022a1', '00000000-0000-0000-0000-0000000022b1',
        '00000000-0000-0000-0000-0000000022c1', 'test', 'test');

DELETE FROM public.measurements WHERE id = '00000000-0000-0000-0000-0000000022c1';

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.treatment_plans WHERE measurement_id IS NOT NULL) THEN
    RAISE EXCEPTION '[set null] plan still points to the deleted measurement';
  END IF;
  IF (SELECT count(*) FROM public.treatment_plans) <> 1 THEN
    RAISE EXCEPTION '[set null] the plan itself must stay';
  END IF;
END
$$;
