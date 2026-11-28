-- ============================================================
-- RLS tests for 018_field_service (business org, team, CRM, visits).
-- Plain SQL: any failure raises. Run with `npm run test:sql`.
--
-- Users: O owns the company · T technician · A admin · X outsider ·
-- K customer (read share on one pool) · S personal user with a write share.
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

INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-0000000000a1', 'owner@test.dev'),
  ('00000000-0000-0000-0000-0000000000a2', 'tech@test.dev'),
  ('00000000-0000-0000-0000-0000000000a3', 'admin@test.dev'),
  ('00000000-0000-0000-0000-0000000000a4', 'outsider@test.dev'),
  ('00000000-0000-0000-0000-0000000000a5', 'customer@test.dev'),
  ('00000000-0000-0000-0000-0000000000a6', 'sharer@test.dev');

SET ROLE authenticated;

-- ── O creates the company, CRM and pools ────────────────────────────────────
SELECT tests.login('00000000-0000-0000-0000-0000000000a1');
INSERT INTO tests.vars SELECT 'org', public.create_business_organization('Piscinas Azul')::text;
SELECT tests.expect_error('blank company name', $q$SELECT public.create_business_organization('  ')$q$, 'entre 1 e 120');
SELECT tests.expect_count('owner sees company', $q$SELECT 1 FROM public.organizations WHERE kind = 'business'$q$, 1);
SELECT tests.expect_affected('owner renames company',
  $q$UPDATE public.organizations SET name = 'Piscinas Azul Ltda' WHERE kind = 'business'$q$, 1);
SELECT tests.expect_affected('personal org cannot be renamed',
  $q$UPDATE public.organizations SET name = 'X' WHERE kind = 'personal'$q$, 0);

INSERT INTO public.clients (organization_id, name, phone, created_by)
SELECT v::uuid, 'Cliente X', '11999990000', '00000000-0000-0000-0000-0000000000a1' FROM tests.vars WHERE k = 'org';
INSERT INTO public.clients (organization_id, name, created_by)
SELECT v::uuid, 'Cliente Y', '00000000-0000-0000-0000-0000000000a1' FROM tests.vars WHERE k = 'org';
INSERT INTO tests.vars SELECT 'client_x', id::text FROM public.clients WHERE name = 'Cliente X';
INSERT INTO tests.vars SELECT 'client_y', id::text FROM public.clients WHERE name = 'Cliente Y';

SELECT tests.expect_error('client in personal org',
  $q$INSERT INTO public.clients (organization_id, name, created_by)
     SELECT id, 'P', '00000000-0000-0000-0000-0000000000a1' FROM public.organizations WHERE kind = 'personal'$q$, 'empresa');

-- organization_id sent by the app is ignored: the client's one wins
INSERT INTO public.properties (organization_id, client_id, label, created_by)
SELECT (SELECT id FROM public.organizations WHERE kind = 'personal'), v::uuid, 'Casa X', '00000000-0000-0000-0000-0000000000a1'
FROM tests.vars WHERE k = 'client_x';
INSERT INTO public.properties (client_id, label, created_by)
SELECT v::uuid, 'Casa Y', '00000000-0000-0000-0000-0000000000a1' FROM tests.vars WHERE k = 'client_y';
INSERT INTO tests.vars SELECT 'prop_x', id::text FROM public.properties WHERE label = 'Casa X';
INSERT INTO tests.vars SELECT 'prop_y', id::text FROM public.properties WHERE label = 'Casa Y';
DO $$ BEGIN
  IF (SELECT organization_id FROM public.properties WHERE label = 'Casa X') <> (SELECT v::uuid FROM tests.vars WHERE k = 'org') THEN
    RAISE EXCEPTION '[property org] should come from the client';
  END IF;
END $$;

WITH p AS (
  INSERT INTO public.pools (user_id, organization_id, property_id, name, volume, type)
  SELECT '00000000-0000-0000-0000-0000000000a1', (SELECT v::uuid FROM tests.vars WHERE k = 'org'), v::uuid, 'Piscina X', 40000, 'vinil'
  FROM tests.vars WHERE k = 'prop_x'
  RETURNING id
) INSERT INTO tests.vars SELECT 'pool_x', id::text FROM p;
WITH p AS (
  INSERT INTO public.pools (user_id, organization_id, property_id, name, volume, type)
  SELECT '00000000-0000-0000-0000-0000000000a1', (SELECT v::uuid FROM tests.vars WHERE k = 'org'), v::uuid, 'Piscina Y', 20000, 'fibra'
  FROM tests.vars WHERE k = 'prop_y'
  RETURNING id
) INSERT INTO tests.vars SELECT 'pool_y', id::text FROM p;
-- O's own personal pool
WITH p AS (
  INSERT INTO public.pools (user_id, name, volume, type)
  VALUES ('00000000-0000-0000-0000-0000000000a1', 'Minha casa', 10000, 'vinil') RETURNING id
) INSERT INTO tests.vars SELECT 'pool_personal', id::text FROM p;

SELECT tests.expect_error('property of another org',
  $q$UPDATE public.pools SET property_id = (SELECT v::uuid FROM tests.vars WHERE k = 'prop_x')
     WHERE id = (SELECT v::uuid FROM tests.vars WHERE k = 'pool_personal')$q$, 'mesma empresa');

INSERT INTO public.measurements (pool_id, ph, chlorine, alkalinity) SELECT v::uuid, 7.8, 0.5, 80 FROM tests.vars WHERE k = 'pool_x';
INSERT INTO public.measurements (pool_id, ph, chlorine, alkalinity) SELECT v::uuid, 7.2, 2, 100 FROM tests.vars WHERE k = 'pool_y';
INSERT INTO tests.vars SELECT 'meas_x', id::text FROM public.measurements WHERE ph = 7.8;
INSERT INTO tests.vars SELECT 'meas_y', id::text FROM public.measurements WHERE ph = 7.2;

SELECT tests.expect_error('visit for a personal pool',
  $q$INSERT INTO public.service_visits (pool_id, scheduled_for, created_by)
     SELECT v::uuid, now(), '00000000-0000-0000-0000-0000000000a1' FROM tests.vars WHERE k = 'pool_personal'$q$, 'empresa');
SELECT tests.expect_error('technician outside the team',
  $q$INSERT INTO public.service_visits (pool_id, scheduled_for, technician_id, created_by)
     SELECT v::uuid, now(), '00000000-0000-0000-0000-0000000000a4', '00000000-0000-0000-0000-0000000000a1' FROM tests.vars WHERE k = 'pool_x'$q$, 'equipe');

-- Invitations: technician, admin; 'client' is not an org role you can invite
INSERT INTO tests.vars SELECT 'inv_tech',  token FROM public.create_org_invitation((SELECT v::uuid FROM tests.vars WHERE k = 'org'), 'technician');
INSERT INTO tests.vars SELECT 'inv_admin', token FROM public.create_org_invitation((SELECT v::uuid FROM tests.vars WHERE k = 'org'), 'admin');
SELECT tests.expect_error('client role invite',
  $q$SELECT public.create_org_invitation((SELECT v::uuid FROM tests.vars WHERE k = 'org'), 'client')$q$, 'Papel inválido');
SELECT tests.expect_error('team in personal org',
  $q$SELECT public.create_org_invitation((SELECT id FROM public.organizations WHERE kind = 'personal'), 'technician')$q$, 'empresas');

-- Customer K gets a read share on pool X only (Fase 12 invite); S a write share on pool X
INSERT INTO tests.vars SELECT 'inv_k', token FROM public.create_pool_invitation((SELECT v::uuid FROM tests.vars WHERE k = 'pool_x'), 'read');
INSERT INTO tests.vars SELECT 'inv_s', token FROM public.create_pool_invitation((SELECT v::uuid FROM tests.vars WHERE k = 'pool_x'), 'write');

-- ── X (outsider) ───────────────────────────────────────────────────────────
SELECT tests.login('00000000-0000-0000-0000-0000000000a4');
SELECT tests.expect_count('outsider clients', 'SELECT 1 FROM public.clients', 0);
SELECT tests.expect_count('outsider properties', 'SELECT 1 FROM public.properties', 0);
SELECT tests.expect_count('outsider org invitations', 'SELECT 1 FROM public.org_invitations', 0);
SELECT tests.expect_count('outsider team list',
  $q$SELECT * FROM public.org_members((SELECT v::uuid FROM tests.vars WHERE k = 'org'))$q$, 0);
SELECT tests.expect_error('outsider invites',
  $q$SELECT public.create_org_invitation((SELECT v::uuid FROM tests.vars WHERE k = 'org'), 'technician')$q$, 'administra');
SELECT tests.expect_error('outsider adds client',
  $q$INSERT INTO public.clients (organization_id, name, created_by)
     SELECT v::uuid, 'hack', '00000000-0000-0000-0000-0000000000a4' FROM tests.vars WHERE k = 'org'$q$, 'row-level security');
SELECT tests.expect_count('outsider sees no visit applications',
  $q$SELECT * FROM public.visit_applications(gen_random_uuid())$q$, 0);
SELECT tests.expect_count('outsider sees no company', $q$SELECT 1 FROM public.organizations WHERE kind = 'business'$q$, 0);

-- ── T accepts the technician invite ──────────────────────────────────────────
SELECT tests.login('00000000-0000-0000-0000-0000000000a2');
DO $$ BEGIN
  IF (SELECT status FROM public.get_org_invitation((SELECT v FROM tests.vars WHERE k = 'inv_tech'))) <> 'valid' THEN
    RAISE EXCEPTION '[org preview] invite should be valid';
  END IF;
END $$;
SELECT public.accept_org_invitation((SELECT v FROM tests.vars WHERE k = 'inv_tech'));
SELECT tests.expect_error('org invite single use',
  $q$SELECT public.accept_org_invitation((SELECT v FROM tests.vars WHERE k = 'inv_tech'))$q$, 'já foi usado');
SELECT tests.expect_count('tech sees clients', 'SELECT 1 FROM public.clients', 2);
SELECT tests.expect_count('tech sees company pools', 'SELECT 1 FROM public.pools', 2);
SELECT tests.expect_count('tech sees team', $q$SELECT * FROM public.org_members((SELECT v::uuid FROM tests.vars WHERE k = 'org'))$q$, 2);
SELECT tests.expect_error('tech cannot add client',
  $q$INSERT INTO public.clients (organization_id, name, created_by)
     SELECT v::uuid, 'Z', '00000000-0000-0000-0000-0000000000a2' FROM tests.vars WHERE k = 'org'$q$, 'row-level security');
SELECT tests.expect_affected('tech cannot edit client', 'UPDATE public.clients SET notes = $x$x$x$', 0);
SELECT tests.expect_error('tech cannot invite',
  $q$SELECT public.create_org_invitation((SELECT v::uuid FROM tests.vars WHERE k = 'org'), 'technician')$q$, 'administra');
SELECT tests.expect_error('tech cannot change roles',
  $q$SELECT public.set_org_member_role((SELECT v::uuid FROM tests.vars WHERE k = 'org'), '00000000-0000-0000-0000-0000000000a2', 'admin')$q$, 'dono');

-- T schedules a visit to pool X for themself and runs it
INSERT INTO public.service_visits (organization_id, pool_id, technician_id, scheduled_for, created_by)
SELECT (SELECT id FROM public.organizations WHERE kind = 'personal' AND created_by = '00000000-0000-0000-0000-0000000000a2'),
       v::uuid, '00000000-0000-0000-0000-0000000000a2', now(), '00000000-0000-0000-0000-0000000000a2'
FROM tests.vars WHERE k = 'pool_x';
INSERT INTO tests.vars SELECT 'visit_x', id::text FROM public.service_visits;
DO $$ BEGIN
  IF (SELECT organization_id FROM public.service_visits) <> (SELECT v::uuid FROM tests.vars WHERE k = 'org') THEN
    RAISE EXCEPTION '[visit org] should come from the pool';
  END IF;
END $$;
SELECT tests.expect_error('measurement of another pool',
  $q$UPDATE public.service_visits SET before_measurement_id = (SELECT v::uuid FROM tests.vars WHERE k = 'meas_y')$q$, 'desta piscina');
SELECT tests.expect_affected('tech checks in',
  $q$UPDATE public.service_visits SET status = 'in_progress', check_in_at = now(),
       before_measurement_id = (SELECT v::uuid FROM tests.vars WHERE k = 'meas_x')$q$, 1);
-- An application by O (admin) during the visit shows up for T
SELECT tests.login('00000000-0000-0000-0000-0000000000a1');
INSERT INTO public.products (user_id, name, category, unit, quantity)
VALUES ('00000000-0000-0000-0000-0000000000a1', 'Cloro O', 'chlorine', 'g', 1000);
SELECT public.apply_product_usage((SELECT id FROM public.products WHERE name = 'Cloro O'), 50, 'g', NULL,
  (SELECT v::uuid FROM tests.vars WHERE k = 'meas_x'), NULL, NULL);
SELECT tests.login('00000000-0000-0000-0000-0000000000a2');
SELECT tests.expect_count('tech sees applications of the visit',
  $q$SELECT * FROM public.visit_applications((SELECT v::uuid FROM tests.vars WHERE k = 'visit_x'))$q$, 1);
SELECT tests.expect_error('done without check-out',
  $q$UPDATE public.service_visits SET status = 'done'$q$, 'check');
SELECT tests.expect_error('visit pool is fixed',
  $q$UPDATE public.service_visits SET pool_id = (SELECT v::uuid FROM tests.vars WHERE k = 'pool_y')$q$, 'permission denied');
SELECT tests.expect_error('tech cannot hand the visit to someone else',
  $q$UPDATE public.service_visits SET technician_id = '00000000-0000-0000-0000-0000000000a1'$q$, 'row-level security');
SELECT tests.expect_affected('tech cannot delete visit', 'DELETE FROM public.service_visits', 0);

-- ── A accepts the admin invite ──────────────────────────────────────────────
SELECT tests.login('00000000-0000-0000-0000-0000000000a3');
SELECT public.accept_org_invitation((SELECT v FROM tests.vars WHERE k = 'inv_admin'));
SELECT tests.expect_error('admin cannot invite admins',
  $q$SELECT public.create_org_invitation((SELECT v::uuid FROM tests.vars WHERE k = 'org'), 'admin')$q$, 'dono');
INSERT INTO tests.vars SELECT 'inv_tech2', token FROM public.create_org_invitation((SELECT v::uuid FROM tests.vars WHERE k = 'org'), 'technician');
SELECT tests.expect_count('admin lists invitations', 'SELECT 1 FROM public.org_invitations', 3);
SELECT tests.expect_affected('admin edits client', $q$UPDATE public.clients SET notes = 'VIP' WHERE name = 'Cliente X'$q$, 1);
-- A visit assigned to someone else: admins can update it
INSERT INTO public.service_visits (pool_id, technician_id, scheduled_for, created_by)
SELECT v::uuid, '00000000-0000-0000-0000-0000000000a1', now() + interval '1 day', '00000000-0000-0000-0000-0000000000a3'
FROM tests.vars WHERE k = 'pool_y';
SELECT tests.expect_affected('admin reschedules any visit',
  $q$UPDATE public.service_visits SET scheduled_for = now() + interval '2 days' WHERE pool_id = (SELECT v::uuid FROM tests.vars WHERE k = 'pool_y')$q$, 1);
SELECT tests.expect_error('admin cannot remove the owner',
  $q$SELECT public.remove_org_member((SELECT v::uuid FROM tests.vars WHERE k = 'org'), '00000000-0000-0000-0000-0000000000a1')$q$, 'dono');

-- T cannot update the visit assigned to O
SELECT tests.login('00000000-0000-0000-0000-0000000000a2');
SELECT tests.expect_affected('tech cannot touch a visit of someone else',
  $q$UPDATE public.service_visits SET notes = 'x' WHERE pool_id = (SELECT v::uuid FROM tests.vars WHERE k = 'pool_y')$q$, 0);

-- ── K (customer of X, read share) ────────────────────────────────────────────
SELECT tests.login('00000000-0000-0000-0000-0000000000a5');
SELECT public.accept_pool_invitation((SELECT v FROM tests.vars WHERE k = 'inv_k'));
SELECT tests.expect_count('customer sees only their pool', 'SELECT 1 FROM public.pools', 1);
SELECT tests.expect_count('customer cannot see the other customer pool',
  $q$SELECT 1 FROM public.pools WHERE id = (SELECT v::uuid FROM tests.vars WHERE k = 'pool_y')$q$, 0);
SELECT tests.expect_count('customer sees their visits', 'SELECT 1 FROM public.service_visits', 1);
SELECT tests.expect_count('customer sees no CRM', 'SELECT 1 FROM public.clients', 0);
SELECT tests.expect_count('customer sees visit applications',
  $q$SELECT * FROM public.visit_applications((SELECT v::uuid FROM tests.vars WHERE k = 'visit_x'))$q$, 1);
SELECT tests.expect_affected('customer cannot edit visit', $q$UPDATE public.service_visits SET notes = 'x'$q$, 0);

-- ── S (write share on pool X, not staff) ─────────────────────────────────────
SELECT tests.login('00000000-0000-0000-0000-0000000000a6');
SELECT public.accept_pool_invitation((SELECT v FROM tests.vars WHERE k = 'inv_s'));
SELECT tests.expect_count('sharer sees the visit history', 'SELECT 1 FROM public.service_visits', 1);
SELECT tests.expect_error('sharer cannot open visits',
  $q$INSERT INTO public.service_visits (pool_id, scheduled_for, created_by)
     SELECT v::uuid, now(), '00000000-0000-0000-0000-0000000000a6' FROM tests.vars WHERE k = 'pool_x'$q$, 'row-level security');
SELECT tests.expect_affected('sharer cannot edit visits', $q$UPDATE public.service_visits SET notes = 'x'$q$, 0);

-- ── Reports bucket ────────────────────────────────────────────────────────────
RESET ROLE;
INSERT INTO storage.objects (bucket_id, name)
SELECT 'visit-reports', v || '/r.pdf' FROM tests.vars WHERE k = 'org';
INSERT INTO storage.objects (bucket_id, name) VALUES ('visit-reports', 'not-a-uuid/r.pdf');
SET ROLE authenticated;
SELECT tests.login('00000000-0000-0000-0000-0000000000a2');
SELECT tests.expect_count('staff reads reports', $q$SELECT 1 FROM storage.objects WHERE bucket_id = 'visit-reports'$q$, 1);
SELECT tests.login('00000000-0000-0000-0000-0000000000a5');
SELECT tests.expect_count('customer cannot list reports', $q$SELECT 1 FROM storage.objects WHERE bucket_id = 'visit-reports'$q$, 0);

-- ── Leaving the team ───────────────────────────────────────────────────────────
SELECT tests.login('00000000-0000-0000-0000-0000000000a2');
SELECT public.remove_org_member((SELECT v::uuid FROM tests.vars WHERE k = 'org'), '00000000-0000-0000-0000-0000000000a2');
SELECT tests.expect_count('former tech sees no clients', 'SELECT 1 FROM public.clients', 0);
SELECT tests.expect_count('former tech sees no company pools', 'SELECT 1 FROM public.pools', 0);

SELECT tests.login('00000000-0000-0000-0000-0000000000a1');
DO $$ BEGIN
  IF (SELECT technician_id FROM public.service_visits WHERE id = (SELECT v::uuid FROM tests.vars WHERE k = 'visit_x')) IS NOT NULL THEN
    RAISE EXCEPTION '[leave] open visits of the person should become unassigned';
  END IF;
END $$;
SELECT tests.expect_error('owner cannot leave',
  $q$SELECT public.remove_org_member((SELECT v::uuid FROM tests.vars WHERE k = 'org'), '00000000-0000-0000-0000-0000000000a1')$q$, 'dono');
SELECT public.set_org_member_role((SELECT v::uuid FROM tests.vars WHERE k = 'org'), '00000000-0000-0000-0000-0000000000a3', 'technician');
SELECT tests.expect_count('role changed',
  $q$SELECT 1 FROM public.org_members((SELECT v::uuid FROM tests.vars WHERE k = 'org')) WHERE role = 'technician'$q$, 1);

RESET ROLE;
