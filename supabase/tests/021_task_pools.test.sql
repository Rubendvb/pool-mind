-- ============================================================
-- Tests for 021_task_pools (tasks per pool).
-- Plain SQL: any failure raises. Run with `npm run test:sql`.
--
-- Users: O owner (b1) · W write share (b2) · R read share (b3) · X stranger (b4)
-- ============================================================

CREATE SCHEMA IF NOT EXISTS tests;
CREATE TABLE IF NOT EXISTS tests.vars (k text PRIMARY KEY, v text);
GRANT USAGE ON SCHEMA tests TO authenticated, anon;
GRANT ALL ON tests.vars TO authenticated, anon;

CREATE OR REPLACE FUNCTION tests.login(p_uid uuid) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claim.sub', coalesce(p_uid::text, ''), false);
$$;

-- Runs p_sql and fails unless it raises an error whose message matches p_pattern
CREATE OR REPLACE FUNCTION tests.expect_error(p_label text, p_sql text, p_pattern text DEFAULT '') RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM ILIKE '%' || p_pattern || '%' THEN
      RETURN;
    END IF;
    RAISE EXCEPTION '[%] wrong error: %', p_label, SQLERRM;
  END;
  RAISE EXCEPTION '[%] expected an error, got none', p_label;
END;
$$;

-- Fails unless `SELECT count(*) FROM (p_sql)` = p_expected
CREATE OR REPLACE FUNCTION tests.expect_count(p_label text, p_sql text, p_expected int) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE n int;
BEGIN
  EXECUTE 'SELECT count(*) FROM (' || p_sql || ') q' INTO n;
  IF n IS DISTINCT FROM p_expected THEN
    RAISE EXCEPTION '[%] expected % row(s), got %', p_label, p_expected, n;
  END IF;
END;
$$;

-- Runs an UPDATE/DELETE and fails unless it touched p_expected rows
CREATE OR REPLACE FUNCTION tests.expect_affected(p_label text, p_sql text, p_expected int) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE n int;
BEGIN
  EXECUTE p_sql;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n IS DISTINCT FROM p_expected THEN
    RAISE EXCEPTION '[%] expected % affected row(s), got %', p_label, p_expected, n;
  END IF;
END;
$$;

-- Id saved earlier
CREATE OR REPLACE FUNCTION tests.id(p_k text) RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT v::uuid FROM tests.vars WHERE k = p_k;
$$;

-- Fails unless the scalar query returns p_expected (as text; NULL = 'null')
CREATE OR REPLACE FUNCTION tests.expect_value(p_label text, p_sql text, p_expected text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  EXECUTE p_sql INTO v;
  IF coalesce(v, 'null') <> p_expected THEN
    RAISE EXCEPTION '[%] expected %, got %', p_label, p_expected, coalesce(v, 'null');
  END IF;
END;
$$;

GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA tests TO authenticated, anon;

INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-0000000000c1', 'owner@test.dev'),
  ('00000000-0000-0000-0000-0000000000c2', 'writer@test.dev'),
  ('00000000-0000-0000-0000-0000000000c3', 'reader@test.dev'),
  ('00000000-0000-0000-0000-0000000000c4', 'stranger@test.dev');

SET ROLE authenticated;

SELECT tests.login('00000000-0000-0000-0000-0000000000c1');
WITH p AS (
  INSERT INTO public.pools (user_id, name, volume, type) VALUES (auth.uid(), 'Casa', 30000, 'vinil') RETURNING id
) INSERT INTO tests.vars SELECT 'pool', id::text FROM p;
INSERT INTO tests.vars SELECT 'inv_w', token FROM public.create_pool_invitation(tests.id('pool'), 'write');
INSERT INTO tests.vars SELECT 'inv_r', token FROM public.create_pool_invitation(tests.id('pool'), 'read');
SELECT tests.login('00000000-0000-0000-0000-0000000000c2');
SELECT public.accept_pool_invitation((SELECT v FROM tests.vars WHERE k = 'inv_w'));
SELECT tests.login('00000000-0000-0000-0000-0000000000c3');
SELECT public.accept_pool_invitation((SELECT v FROM tests.vars WHERE k = 'inv_r'));

-- ── Owner: one pool task, one personal task ─────────────────────────────────
SELECT tests.login('00000000-0000-0000-0000-0000000000c1');
INSERT INTO public.tasks (user_id, pool_id, title, category, frequency, next_due)
VALUES (auth.uid(), tests.id('pool'), 'Limpar skimmer', 'piscina', 'semanal', current_date);
INSERT INTO public.tasks (user_id, title, category, frequency, next_due)
VALUES (auth.uid(), 'Podar cerca', 'jardim', 'mensal', current_date);
SELECT tests.expect_count('owner sees both', 'SELECT 1 FROM public.tasks', 2);

-- ── Write share ─────────────────────────────────────────────────────────────
SELECT tests.login('00000000-0000-0000-0000-0000000000c2');
SELECT tests.expect_count('writer sees only the pool task', 'SELECT 1 FROM public.tasks', 1);
SELECT tests.expect_affected('writer completes the pool task',
  $q$UPDATE public.tasks SET status = 'concluida' WHERE title = 'Limpar skimmer'$q$, 1);
SELECT tests.expect_value('trigger still advances it',
  $q$SELECT status || ' ' || (next_due = current_date + 7) FROM public.tasks WHERE title = 'Limpar skimmer'$q$, 'pendente true');
SELECT tests.expect_affected('writer cannot touch the personal task',
  $q$UPDATE public.tasks SET title = 'x' WHERE title = 'Podar cerca'$q$, 0);
SELECT tests.expect_error('writer cannot move a pool task into a personal list',
  $q$UPDATE public.tasks SET pool_id = NULL WHERE title = 'Limpar skimmer'$q$, 'row-level security');
SELECT tests.expect_error('creator is fixed',
  $q$UPDATE public.tasks SET user_id = auth.uid() WHERE title = 'Limpar skimmer'$q$, 'permission denied');
SELECT tests.expect_error('writer cannot create a task as someone else',
  $q$INSERT INTO public.tasks (user_id, pool_id, title, category, frequency, next_due)
     VALUES ('00000000-0000-0000-0000-0000000000c1', tests.id('pool'), 'x', 'piscina', 'unica', current_date)$q$, 'row-level security');
INSERT INTO public.tasks (user_id, pool_id, title, category, frequency, next_due)
VALUES (auth.uid(), tests.id('pool'), 'Escovar paredes', 'piscina', 'semanal', current_date);

-- ── Read share ──────────────────────────────────────────────────────────────
SELECT tests.login('00000000-0000-0000-0000-0000000000c3');
SELECT tests.expect_count('reader sees the pool tasks', 'SELECT 1 FROM public.tasks', 2);
SELECT tests.expect_affected('reader cannot complete', $q$UPDATE public.tasks SET status = 'concluida'$q$, 0);
SELECT tests.expect_affected('reader cannot delete', 'DELETE FROM public.tasks', 0);
SELECT tests.expect_error('reader cannot create a pool task',
  $q$INSERT INTO public.tasks (user_id, pool_id, title, category, frequency, next_due)
     VALUES (auth.uid(), tests.id('pool'), 'x', 'piscina', 'unica', current_date)$q$, 'row-level security');
INSERT INTO public.tasks (user_id, title, category, frequency, next_due)
VALUES (auth.uid(), 'Minha tarefa', 'casa', 'unica', current_date);
SELECT tests.expect_count('reader keeps a personal list', 'SELECT 1 FROM public.tasks WHERE pool_id IS NULL', 1);

-- ── Stranger ────────────────────────────────────────────────────────────────
SELECT tests.login('00000000-0000-0000-0000-0000000000c4');
SELECT tests.expect_count('stranger sees nothing', 'SELECT 1 FROM public.tasks', 0);
SELECT tests.expect_error('stranger cannot attach a task to the pool',
  $q$INSERT INTO public.tasks (user_id, pool_id, title, category, frequency, next_due)
     VALUES (auth.uid(), tests.id('pool'), 'x', 'piscina', 'unica', current_date)$q$, 'row-level security');

-- ── Owner moves tasks; deleting the pool takes its tasks ────────────────────
SELECT tests.login('00000000-0000-0000-0000-0000000000c1');
SELECT tests.expect_affected('owner moves the personal task into the pool',
  $q$UPDATE public.tasks SET pool_id = tests.id('pool') WHERE title = 'Podar cerca'$q$, 1);
SELECT tests.expect_affected('and back',
  $q$UPDATE public.tasks SET pool_id = NULL WHERE title = 'Podar cerca'$q$, 1);
SELECT tests.expect_error('owner cannot take over the writer task',
  $q$UPDATE public.tasks SET pool_id = NULL WHERE title = 'Escovar paredes'$q$, 'row-level security');
SELECT tests.expect_affected('owner deletes the pool', $q$DELETE FROM public.pools WHERE id = tests.id('pool')$q$, 1);
SELECT tests.expect_count('pool tasks went with it, the personal one stays',
  $q$SELECT 1 FROM public.tasks WHERE title = 'Podar cerca'$q$, 1);
RESET ROLE;
SELECT tests.expect_count('no task left on the deleted pool', 'SELECT 1 FROM public.tasks WHERE pool_id IS NOT NULL', 0);
