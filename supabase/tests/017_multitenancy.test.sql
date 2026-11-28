-- ============================================================
-- RLS tests for 017_multitenancy (cross-user access).
-- Plain SQL (no pgTAP): any failure raises an exception.
-- Run with `npm run test:sql` (PGlite, applies every migration first), or
-- inside a transaction on a local Supabase:  BEGIN; \i this file; ROLLBACK;
--
-- Users: A owns the pool · B accepts a 'write' invite · C accepts a 'read'
-- invite · D is an outsider.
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

GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA tests TO authenticated, anon;

-- Users (the auth trigger creates their personal organizations)
INSERT INTO auth.users (id, email) VALUES
  ('aaaaaaaa-0000-0000-0000-000000000001', 'a@test.dev'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'b@test.dev'),
  ('cccccccc-0000-0000-0000-000000000003', 'c@test.dev'),
  ('dddddddd-0000-0000-0000-000000000004', 'd@test.dev');

DO $$ BEGIN
  IF (SELECT count(*) FROM public.memberships WHERE role = 'owner') <> 4 THEN
    RAISE EXCEPTION '[signup] every user should own a personal organization';
  END IF;
END $$;

-- Photo files (Storage would create them on upload)
INSERT INTO storage.objects (bucket_id, name) VALUES
  ('measurement-photos', 'bbbbbbbb-0000-0000-0000-000000000002/b.jpg'),
  ('measurement-photos', 'dddddddd-0000-0000-0000-000000000004/d.jpg');

INSERT INTO tests.vars SELECT 'org_d', id::text FROM public.organizations
WHERE created_by = 'dddddddd-0000-0000-0000-000000000004';

SET ROLE authenticated;

-- ── A creates a pool (INSERT … RETURNING must pass the SELECT policy) ─────────
SELECT tests.login('aaaaaaaa-0000-0000-0000-000000000001');
WITH p AS (
  INSERT INTO public.pools (user_id, name, volume, type)
  VALUES ('aaaaaaaa-0000-0000-0000-000000000001', 'Casa', 30000, 'vinil')
  RETURNING id
)
INSERT INTO tests.vars SELECT 'pool', id::text FROM p;

DO $$ BEGIN
  IF (SELECT access FROM public.my_pool_access() WHERE pool_id = (SELECT v::uuid FROM tests.vars WHERE k = 'pool')) <> 'manage' THEN
    RAISE EXCEPTION '[owner] A should manage the pool';
  END IF;
END $$;

SELECT tests.expect_error('pool in foreign org',
  $q$INSERT INTO public.pools (user_id, organization_id, name, volume, type)
     SELECT 'aaaaaaaa-0000-0000-0000-000000000001', v::uuid, 'X', 1000, 'vinil' FROM tests.vars WHERE k = 'org_d'$q$, 'row-level security');

INSERT INTO public.measurements (pool_id, ph, chlorine, alkalinity)
SELECT v::uuid, 7.8, 1, 90 FROM tests.vars WHERE k = 'pool';

-- Invitations
INSERT INTO tests.vars SELECT 'inv_write', token FROM public.create_pool_invitation((SELECT v::uuid FROM tests.vars WHERE k = 'pool'), 'write');
INSERT INTO tests.vars SELECT 'inv_read',  token FROM public.create_pool_invitation((SELECT v::uuid FROM tests.vars WHERE k = 'pool'), 'read');
INSERT INTO tests.vars SELECT 'inv_old',   token FROM public.create_pool_invitation((SELECT v::uuid FROM tests.vars WHERE k = 'pool'), 'read');
SELECT tests.expect_error('bad permission',
  $q$SELECT public.create_pool_invitation((SELECT v::uuid FROM tests.vars WHERE k = 'pool'), 'manage')$q$, 'Permissão inválida');
SELECT tests.expect_count('token stored hashed only',
  $q$SELECT 1 FROM public.pool_invitations WHERE encode(token_hash, 'escape') LIKE '%' || (SELECT v FROM tests.vars WHERE k = 'inv_write') || '%'$q$, 0);

-- ── D (outsider) sees nothing and can't write ───────────────────────────────
SELECT tests.login('dddddddd-0000-0000-0000-000000000004');
SELECT tests.expect_count('outsider pools', 'SELECT 1 FROM public.pools', 0);
SELECT tests.expect_count('outsider measurements', 'SELECT 1 FROM public.measurements', 0);
SELECT tests.expect_count('outsider invitations', 'SELECT 1 FROM public.pool_invitations', 0);
SELECT tests.expect_error('outsider measurement insert',
  $q$INSERT INTO public.measurements (pool_id, ph, chlorine, alkalinity) SELECT v::uuid, 7, 1, 80 FROM tests.vars WHERE k = 'pool'$q$,
  'row-level security');
SELECT tests.expect_error('outsider invite',
  $q$SELECT public.create_pool_invitation((SELECT v::uuid FROM tests.vars WHERE k = 'pool'), 'write')$q$, 'administra');
SELECT tests.expect_affected('outsider pool update',
  $q$UPDATE public.pools SET name = 'hack' WHERE id = (SELECT v::uuid FROM tests.vars WHERE k = 'pool')$q$, 0);
SELECT tests.expect_error('outsider share insert',
  $q$INSERT INTO public.pool_shares (pool_id, user_id, permission)
     SELECT v::uuid, 'dddddddd-0000-0000-0000-000000000004', 'write' FROM tests.vars WHERE k = 'pool'$q$, 'permission denied');
SELECT tests.expect_count('outsider members list',
  $q$SELECT * FROM public.pool_members((SELECT v::uuid FROM tests.vars WHERE k = 'pool'))$q$, 0);

-- ── B accepts the write invite ──────────────────────────────────────────────
SELECT tests.login('bbbbbbbb-0000-0000-0000-000000000002');
DO $$ BEGIN
  IF (SELECT status FROM public.get_pool_invitation((SELECT v FROM tests.vars WHERE k = 'inv_write'))) <> 'valid' THEN
    RAISE EXCEPTION '[preview] invite should be valid';
  END IF;
END $$;
SELECT public.accept_pool_invitation((SELECT v FROM tests.vars WHERE k = 'inv_write'));
SELECT tests.expect_count('writer sees pool', 'SELECT 1 FROM public.pools', 1);
SELECT tests.expect_count('writer sees measurement', 'SELECT 1 FROM public.measurements', 1);

INSERT INTO public.measurements (pool_id, ph, chlorine, alkalinity, image_url)
SELECT v::uuid, 7.4, 2, 100, 'bbbbbbbb-0000-0000-0000-000000000002/b.jpg' FROM tests.vars WHERE k = 'pool';
-- A writer pointing a measurement at an outsider's photo must not gain access to it
INSERT INTO public.measurements (pool_id, ph, chlorine, alkalinity, image_url)
SELECT v::uuid, 7.4, 2, 100, 'dddddddd-0000-0000-0000-000000000004/d.jpg' FROM tests.vars WHERE k = 'pool';

SELECT tests.expect_affected('writer edits measurement',
  $q$UPDATE public.measurements SET notes = 'ok' WHERE pool_id = (SELECT v::uuid FROM tests.vars WHERE k = 'pool')$q$, 3);
SELECT tests.expect_affected('writer cannot edit pool',
  $q$UPDATE public.pools SET name = 'B' WHERE id = (SELECT v::uuid FROM tests.vars WHERE k = 'pool')$q$, 0);
SELECT tests.expect_affected('writer cannot delete pool',
  $q$DELETE FROM public.pools WHERE id = (SELECT v::uuid FROM tests.vars WHERE k = 'pool')$q$, 0);
SELECT tests.expect_affected('writer cannot raise own permission',
  $q$UPDATE public.pool_shares SET permission = 'write' WHERE user_id = 'bbbbbbbb-0000-0000-0000-000000000002'$q$, 0);
SELECT tests.expect_count('writer cannot list invitations', 'SELECT 1 FROM public.pool_invitations', 0);
SELECT tests.expect_error('writer cannot invite',
  $q$SELECT public.create_pool_invitation((SELECT v::uuid FROM tests.vars WHERE k = 'pool'), 'read')$q$, 'administra');
SELECT tests.expect_error('invite single use',
  $q$SELECT public.accept_pool_invitation((SELECT v FROM tests.vars WHERE k = 'inv_write'))$q$, 'já foi usado');

-- B's own product, applied to the shared pool
INSERT INTO public.products (user_id, name, category, unit, quantity, concentration, catalog_key)
VALUES ('bbbbbbbb-0000-0000-0000-000000000002', 'Tricloro B', 'cloro', 'g', 1000, 90, 'tricloro');
INSERT INTO tests.vars SELECT 'product_b', id::text FROM public.products WHERE name = 'Tricloro B';
SELECT public.apply_product_usage(
  (SELECT v::uuid FROM tests.vars WHERE k = 'product_b'), 100, 'g', 5,
  (SELECT id FROM public.measurements WHERE ph = 7.8), NULL, NULL);

-- B creates a treatment plan; equipment and a pressure log
INSERT INTO public.treatment_plans (user_id, pool_id, engine_version, ranges_version)
SELECT 'bbbbbbbb-0000-0000-0000-000000000002', v::uuid, 'test', 'test' FROM tests.vars WHERE k = 'pool';
INSERT INTO public.pool_equipment (user_id, pool_id, kind, name)
SELECT 'bbbbbbbb-0000-0000-0000-000000000002', v::uuid, 'filter', 'Filtro' FROM tests.vars WHERE k = 'pool';
INSERT INTO public.filter_pressure_logs (user_id, equipment_id, pressure_kgf)
SELECT 'bbbbbbbb-0000-0000-0000-000000000002', id, 1.2 FROM public.pool_equipment;

-- ── C accepts the read invite ───────────────────────────────────────────────
SELECT tests.login('cccccccc-0000-0000-0000-000000000003');
SELECT public.accept_pool_invitation((SELECT v FROM tests.vars WHERE k = 'inv_read'));
SELECT tests.expect_count('reader sees measurements', 'SELECT 1 FROM public.measurements', 3);
SELECT tests.expect_count('reader sees B plan', 'SELECT 1 FROM public.treatment_plans', 1);
SELECT tests.expect_count('reader sees pressure log', 'SELECT 1 FROM public.filter_pressure_logs', 1);
SELECT tests.expect_error('reader cannot measure',
  $q$INSERT INTO public.measurements (pool_id, ph, chlorine, alkalinity) SELECT v::uuid, 7, 1, 80 FROM tests.vars WHERE k = 'pool'$q$,
  'row-level security');
SELECT tests.expect_affected('reader cannot edit measurement',
  'UPDATE public.measurements SET notes = $x$hack$x$', 0);
SELECT tests.expect_error('reader cannot create plan',
  $q$INSERT INTO public.treatment_plans (user_id, pool_id, engine_version, ranges_version)
     SELECT 'cccccccc-0000-0000-0000-000000000003', v::uuid, 't', 't' FROM tests.vars WHERE k = 'pool'$q$, 'row-level security');
SELECT tests.expect_affected('reader cannot delete log', 'DELETE FROM public.filter_pressure_logs', 0);
SELECT tests.expect_count('reader sees writer photo',
  $q$SELECT 1 FROM storage.objects WHERE name = 'bbbbbbbb-0000-0000-0000-000000000002/b.jpg'$q$, 1);
SELECT tests.expect_count('reader cannot see outsider photo',
  $q$SELECT 1 FROM storage.objects WHERE name = 'dddddddd-0000-0000-0000-000000000004/d.jpg'$q$, 0);
SELECT tests.expect_count('reader does not see B applications (cost) directly', 'SELECT 1 FROM public.product_applications', 0);
SELECT tests.expect_count('reader sees CYA applications',
  $q$SELECT * FROM public.pool_cya_applications((SELECT v::uuid FROM tests.vars WHERE k = 'pool'), now() - interval '1 day')$q$, 1);
SELECT tests.expect_count('reader sees managers + self',
  $q$SELECT * FROM public.pool_members((SELECT v::uuid FROM tests.vars WHERE k = 'pool'))$q$, 2);

INSERT INTO public.products (user_id, name, category, unit, quantity)
VALUES ('cccccccc-0000-0000-0000-000000000003', 'Cloro C', 'cloro', 'g', 1000);
SELECT tests.expect_error('reader cannot apply product',
  $q$SELECT public.apply_product_usage((SELECT id FROM public.products WHERE name = 'Cloro C'), 10, 'g', 1,
       (SELECT id FROM public.measurements WHERE ph = 7.8), NULL, NULL)$q$, 'sem permissão');

-- ── Outsider still blind after shares exist ─────────────────────────────────
SELECT tests.login('dddddddd-0000-0000-0000-000000000004');
SELECT tests.expect_count('outsider plans', 'SELECT 1 FROM public.treatment_plans', 0);
SELECT tests.expect_count('outsider equipment', 'SELECT 1 FROM public.pool_equipment', 0);
SELECT tests.expect_count('outsider own photo still visible',
  $q$SELECT 1 FROM storage.objects WHERE name = 'dddddddd-0000-0000-0000-000000000004/d.jpg'$q$, 1);
SELECT tests.expect_count('outsider CYA applications',
  $q$SELECT * FROM public.pool_cya_applications((SELECT v::uuid FROM tests.vars WHERE k = 'pool'), now() - interval '1 day')$q$, 0);

-- ── A (manager) ──────────────────────────────────────────────────────────────
SELECT tests.login('aaaaaaaa-0000-0000-0000-000000000001');
SELECT tests.expect_count('manager sees all members',
  $q$SELECT * FROM public.pool_members((SELECT v::uuid FROM tests.vars WHERE k = 'pool'))$q$, 3);
SELECT tests.expect_count('manager sees invitations', 'SELECT 1 FROM public.pool_invitations', 3);
SELECT tests.expect_count('manager sees B plan (safety interval)', 'SELECT 1 FROM public.treatment_plans', 1);
SELECT tests.expect_affected('manager deletes B log', 'DELETE FROM public.filter_pressure_logs', 1);
SELECT tests.expect_affected('manager downgrades B',
  $q$UPDATE public.pool_shares SET permission = 'read' WHERE user_id = 'bbbbbbbb-0000-0000-0000-000000000002'$q$, 1);
SELECT tests.expect_affected('manager revokes invite',
  $q$UPDATE public.pool_invitations SET revoked_at = now() WHERE accepted_at IS NULL$q$, 1);
SELECT tests.expect_error('manager cannot change invite permission',
  $q$UPDATE public.pool_invitations SET permission = 'write'$q$, 'permission denied');
SELECT tests.expect_error('manager cannot move pool to another org',
  $q$UPDATE public.pools SET organization_id = organization_id$q$, 'permission denied');
SELECT tests.expect_affected('manager renames pool',
  $q$UPDATE public.pools SET name = 'Casa de praia'$q$, 1);
-- Every column poolSchema sends (POOL_UPDATABLE_COLUMNS) must be in the GRANT
SELECT tests.expect_affected('manager updates every pool form column',
  $q$UPDATE public.pools SET name = 'Casa', volume = 32000, type = 'fibra', shape = 'rectangular',
       length_m = 8, width_m = 4, diameter_m = NULL, depth_min_m = 1, depth_max_m = 1.5,
       volume_adjustment_l = 0, surface_area_m2 = 32, installed_at = '2020-01-01'$q$, 1);

-- ── D tries the revoked invite ─────────────────────────────────────────────
SELECT tests.login('dddddddd-0000-0000-0000-000000000004');
SELECT tests.expect_error('revoked invite',
  $q$SELECT public.accept_pool_invitation((SELECT v FROM tests.vars WHERE k = 'inv_old'))$q$, 'cancelado');
SELECT tests.expect_error('unknown invite',
  $q$SELECT public.accept_pool_invitation('nope')$q$, 'não encontrado');

-- ── B was downgraded, then leaves ──────────────────────────────────────────
SELECT tests.login('bbbbbbbb-0000-0000-0000-000000000002');
SELECT tests.expect_error('downgraded writer cannot measure',
  $q$INSERT INTO public.measurements (pool_id, ph, chlorine, alkalinity) SELECT v::uuid, 7, 1, 80 FROM tests.vars WHERE k = 'pool'$q$,
  'row-level security');
SELECT tests.expect_affected('member leaves', 'DELETE FROM public.pool_shares', 1);
SELECT tests.expect_count('left member sees nothing', 'SELECT 1 FROM public.pools', 0);

-- ── Anonymous ───────────────────────────────────────────────────────────────
SELECT tests.login(NULL);
RESET ROLE;
SET ROLE anon;
SELECT tests.expect_error('anon cannot call access functions',
  $q$SELECT public.can_read_pool((SELECT v::uuid FROM tests.vars WHERE k = 'pool'))$q$, 'permission denied');
RESET ROLE;

SELECT 'multitenancy tests passed' AS result;
