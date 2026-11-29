-- ============================================================
-- Tests for 020_intelligence (pool city and product use).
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
  ('00000000-0000-0000-0000-0000000000b1', 'owner@test.dev'),
  ('00000000-0000-0000-0000-0000000000b2', 'writer@test.dev'),
  ('00000000-0000-0000-0000-0000000000b3', 'reader@test.dev'),
  ('00000000-0000-0000-0000-0000000000b4', 'stranger@test.dev');

SET ROLE authenticated;

SELECT tests.login('00000000-0000-0000-0000-0000000000b1');
WITH p AS (
  INSERT INTO public.pools (user_id, name, volume, type) VALUES (auth.uid(), 'Casa', 30000, 'vinil') RETURNING id
) INSERT INTO tests.vars SELECT 'pool', id::text FROM p;
INSERT INTO tests.vars SELECT 'inv_w', token FROM public.create_pool_invitation(tests.id('pool'), 'write');
INSERT INTO tests.vars SELECT 'inv_r', token FROM public.create_pool_invitation(tests.id('pool'), 'read');
SELECT tests.login('00000000-0000-0000-0000-0000000000b2');
SELECT public.accept_pool_invitation((SELECT v FROM tests.vars WHERE k = 'inv_w'));
SELECT tests.login('00000000-0000-0000-0000-0000000000b3');
SELECT public.accept_pool_invitation((SELECT v FROM tests.vars WHERE k = 'inv_r'));

-- ── City ────────────────────────────────────────────────────────────────────
SELECT tests.login('00000000-0000-0000-0000-0000000000b1');
SELECT tests.expect_affected('manager sets the city',
  $q$UPDATE public.pools SET latitude = -23.55, longitude = -46.63, location_label = 'São Paulo, SP'$q$, 1);
SELECT tests.expect_error('the city is all or nothing',
  $q$UPDATE public.pools SET latitude = NULL$q$, 'pools_location_complete');
SELECT tests.expect_error('invalid latitude',
  $q$UPDATE public.pools SET latitude = 91$q$, 'latitude');
SELECT tests.login('00000000-0000-0000-0000-0000000000b2');
SELECT tests.expect_count('write share reads the city', 'SELECT 1 FROM public.pools WHERE location_label IS NOT NULL', 1);
SELECT tests.expect_affected('write share cannot change the city',
  $q$UPDATE public.pools SET latitude = 0, longitude = 0, location_label = 'X'$q$, 0);
SELECT tests.login('00000000-0000-0000-0000-0000000000b3');
SELECT tests.expect_affected('read share cannot change the city',
  $q$UPDATE public.pools SET latitude = 0, longitude = 0, location_label = 'X'$q$, 0);
SELECT tests.login('00000000-0000-0000-0000-0000000000b1');
SELECT tests.expect_affected('manager removes the city',
  $q$UPDATE public.pools SET latitude = NULL, longitude = NULL, location_label = NULL$q$, 1);

-- ── Product use ─────────────────────────────────────────────────────────────
WITH p AS (
  INSERT INTO public.products (user_id, name, category, unit, quantity)
  VALUES (auth.uid(), 'Cloro', 'chlorine', 'g', 1000) RETURNING id
) INSERT INTO tests.vars SELECT 'prod', id::text FROM p;
SELECT tests.expect_value('no use yet', 'SELECT consumed FROM public.product_consumption()', '0');

RESET ROLE;
-- History the app would have written: 2 uses on one day, 1 on another, 1 before the window
UPDATE public.inventory_movements SET created_at = now() - interval '120 days' WHERE kind = 'in';
INSERT INTO public.inventory_movements (product_id, lot_id, kind, quantity, unit, created_at)
SELECT tests.id('prod'), l.id, 'out', x.q, x.u, now() - x.ago
FROM public.inventory_lots l, (VALUES
  (-100::numeric, 'g', interval '10 days'), (-50, 'g', interval '10 days'), (-30, 'g', interval '40 days'),
  (-500, 'g', interval '100 days'), (-7, 'kg', interval '5 days')
) AS x(q, u, ago);
-- A counting correction isn't use
INSERT INTO public.inventory_movements (product_id, lot_id, kind, quantity, unit, created_at)
SELECT tests.id('prod'), id, 'adjust', -200, 'g', now() - interval '3 days' FROM public.inventory_lots;
SET ROLE authenticated;

SELECT tests.expect_value('only uses in the window and in the current unit',
  'SELECT consumed::int FROM public.product_consumption()', '180');
SELECT tests.expect_value('distinct days of use', 'SELECT use_days FROM public.product_consumption()', '2');
SELECT tests.expect_value('tracked since the first movement',
  $q$SELECT (tracked_since < now() - interval '119 days')::text FROM public.product_consumption()$q$, 'true');
SELECT tests.login('00000000-0000-0000-0000-0000000000b4');
SELECT tests.expect_count('stranger sees no use', 'SELECT 1 FROM public.product_consumption()', 0);
SELECT tests.login('00000000-0000-0000-0000-0000000000b2');
SELECT tests.expect_count('a pool share does not expose the stock', 'SELECT 1 FROM public.product_consumption()', 0);

-- Stopped and restarted: the old history no longer counts. (now() is fixed only
-- inside a transaction, so the restart below is always later than the stop.)
SELECT tests.login('00000000-0000-0000-0000-0000000000b1');
SELECT public.stop_stock_tracking(tests.id('prod'));
SELECT tests.expect_count('untracked product has no row', 'SELECT 1 FROM public.product_consumption()', 0);
RESET ROLE;
UPDATE public.inventory_movements SET created_at = now() - interval '1 minute'
  WHERE reason = 'Controle de estoque desativado';
SET ROLE authenticated;
SELECT public.add_stock_entry(tests.id('prod'), 500, 'g', NULL, NULL, NULL, NULL);
SELECT tests.expect_value('use before the stop is left out', 'SELECT consumed::int FROM public.product_consumption()', '0');
SELECT tests.expect_value('tracking restarts after the stop',
  $q$SELECT (tracked_since > now() - interval '1 minute')::text FROM public.product_consumption()$q$, 'true');

SELECT tests.login(NULL);
RESET ROLE;
SET ROLE anon;
SELECT tests.expect_error('anon cannot read use', 'SELECT 1 FROM public.product_consumption()', 'permission denied');
RESET ROLE;

SELECT 'intelligence tests passed' AS result;
