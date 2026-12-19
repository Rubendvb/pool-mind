-- ============================================================
-- Tests for 003_push_subscriptions (RLS of the push subscriptions).
-- Plain SQL: any failure raises. Run with `npm run test:sql`.
--
-- The subscribe route (src/app/api/push/subscribe/route.ts) upserts on
-- `endpoint` and answers 409 ENDPOINT_TAKEN when Postgres refuses with 42501.
-- These tests pin that assumption with the statement PostgREST sends.
--
-- Users: A (d1) · B (d2)
-- ============================================================

CREATE SCHEMA IF NOT EXISTS tests;

CREATE OR REPLACE FUNCTION tests.login(p_uid uuid) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claim.sub', coalesce(p_uid::text, ''), false);
$$;

-- Runs p_sql and fails unless Postgres refuses it with SQLSTATE 42501
CREATE OR REPLACE FUNCTION tests.expect_rls_error(p_label text, p_sql text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN insufficient_privilege THEN
    RETURN;
  END;
  RAISE EXCEPTION '[%] expected SQLSTATE 42501, got no error', p_label;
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

GRANT USAGE ON SCHEMA tests TO authenticated, anon;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA tests TO authenticated, anon;

INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-0000000000d1', 'a@test.dev'),
  ('00000000-0000-0000-0000-0000000000d2', 'b@test.dev');

SET ROLE authenticated;

-- A subscribes this device
SELECT tests.login('00000000-0000-0000-0000-0000000000d1');
INSERT INTO public.push_subscriptions (user_id, endpoint, p256dh, auth)
VALUES (auth.uid(), 'https://fcm.googleapis.com/fcm/send/shared', 'p256dh-a', 'auth-a');

-- A renews the keys of its own endpoint: the upsert takes the UPDATE path
SELECT tests.expect_affected('upsert do próprio endpoint',
  $q$INSERT INTO public.push_subscriptions (auth, endpoint, p256dh, user_id)
     VALUES ('auth-a2', 'https://fcm.googleapis.com/fcm/send/shared', 'p256dh-a2', auth.uid())
     ON CONFLICT (endpoint) DO UPDATE
       SET auth = EXCLUDED.auth, endpoint = EXCLUDED.endpoint, p256dh = EXCLUDED.p256dh, user_id = EXCLUDED.user_id$q$, 1);

-- A cannot hand its subscription to B
SELECT tests.expect_rls_error('transferir para outra conta',
  $q$UPDATE public.push_subscriptions SET user_id = '00000000-0000-0000-0000-0000000000d2'$q$);

-- B, same browser endpoint (e.g. after switching accounts on a shared phone)
SELECT tests.login('00000000-0000-0000-0000-0000000000d2');

-- The upsert PostgREST sends for supabase-js .upsert(..., { onConflict: "endpoint" })
-- must fail with 42501 (the route turns it into 409), never silently succeed
SELECT tests.expect_rls_error('upsert de endpoint de outra conta',
  $q$INSERT INTO public.push_subscriptions (auth, endpoint, p256dh, user_id)
     VALUES ('auth-b', 'https://fcm.googleapis.com/fcm/send/shared', 'p256dh-b', auth.uid())
     ON CONFLICT (endpoint) DO UPDATE
       SET auth = EXCLUDED.auth, endpoint = EXCLUDED.endpoint, p256dh = EXCLUDED.p256dh, user_id = EXCLUDED.user_id$q$);

SELECT tests.expect_value('B não vê a inscrição de A', 'SELECT count(*) FROM public.push_subscriptions', '0');
SELECT tests.expect_affected('B não altera a inscrição de A',
  $q$UPDATE public.push_subscriptions SET user_id = auth.uid()$q$, 0);
SELECT tests.expect_affected('B não apaga a inscrição de A',
  $q$DELETE FROM public.push_subscriptions WHERE endpoint = 'https://fcm.googleapis.com/fcm/send/shared'$q$, 0);
SELECT tests.expect_rls_error('B não cria inscrição em nome de A',
  $q$INSERT INTO public.push_subscriptions (user_id, endpoint, p256dh, auth)
     VALUES ('00000000-0000-0000-0000-0000000000d1', 'https://fcm.googleapis.com/fcm/send/other', 'p', 'a')$q$);

-- B's new endpoint (what the client gets after unsubscribe + subscribe on 409)
SELECT tests.expect_affected('upsert de endpoint novo',
  $q$INSERT INTO public.push_subscriptions (auth, endpoint, p256dh, user_id)
     VALUES ('auth-b', 'https://fcm.googleapis.com/fcm/send/new-b', 'p256dh-b', auth.uid())
     ON CONFLICT (endpoint) DO UPDATE
       SET auth = EXCLUDED.auth, endpoint = EXCLUDED.endpoint, p256dh = EXCLUDED.p256dh, user_id = EXCLUDED.user_id$q$, 1);
SELECT tests.expect_value('B vê só a própria inscrição', 'SELECT count(*) FROM public.push_subscriptions', '1');

-- A's row came through untouched
RESET ROLE;
SELECT tests.expect_value('linha de A intacta',
  $q$SELECT user_id || ' ' || p256dh || ' ' || auth FROM public.push_subscriptions
     WHERE endpoint = 'https://fcm.googleapis.com/fcm/send/shared'$q$,
  '00000000-0000-0000-0000-0000000000d1 p256dh-a2 auth-a2');
