-- ============================================================
-- Tests for 019_erp (company stock, lots, costs, contracts, budgets, audit).
-- Plain SQL: any failure raises. Run with `npm run test:sql`.
--
-- Users: O owner (a1) · T technician (a2) · A admin (a3) · R admin of another
-- company (a4) · K customer, read share (a5) · S write share, not staff (a6).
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
  ('00000000-0000-0000-0000-0000000000a1', 'owner@test.dev'),
  ('00000000-0000-0000-0000-0000000000a2', 'tech@test.dev'),
  ('00000000-0000-0000-0000-0000000000a3', 'admin@test.dev'),
  ('00000000-0000-0000-0000-0000000000a4', 'rival@test.dev'),
  ('00000000-0000-0000-0000-0000000000a5', 'customer@test.dev'),
  ('00000000-0000-0000-0000-0000000000a6', 'sharer@test.dev');

SET ROLE authenticated;

-- ── Setup: O's company, one client, one pool, team and shares ────────────────
SELECT tests.login('00000000-0000-0000-0000-0000000000a1');
INSERT INTO tests.vars SELECT 'org', public.create_business_organization('Piscinas Azul')::text;
INSERT INTO public.clients (organization_id, name, created_by) VALUES (tests.id('org'), 'Cliente X', auth.uid());
INSERT INTO tests.vars SELECT 'client', id::text FROM public.clients;
INSERT INTO public.properties (client_id, label, created_by) VALUES (tests.id('client'), 'Casa', auth.uid());
WITH p AS (
  INSERT INTO public.pools (user_id, organization_id, property_id, name, volume, type)
  SELECT auth.uid(), tests.id('org'), id, 'Piscina X', 40000, 'vinil' FROM public.properties RETURNING id
) INSERT INTO tests.vars SELECT 'pool', id::text FROM p;
WITH p AS (
  INSERT INTO public.pools (user_id, name, volume, type) VALUES (auth.uid(), 'Minha', 10000, 'vinil') RETURNING id
) INSERT INTO tests.vars SELECT 'pool_personal', id::text FROM p;
WITH m AS (
  INSERT INTO public.measurements (pool_id, ph, chlorine, alkalinity) VALUES (tests.id('pool'), 7.8, 0.5, 80) RETURNING id
) INSERT INTO tests.vars SELECT 'meas', id::text FROM m;
WITH m AS (
  INSERT INTO public.measurements (pool_id, ph, chlorine, alkalinity) VALUES (tests.id('pool_personal'), 7.2, 1, 90) RETURNING id
) INSERT INTO tests.vars SELECT 'meas_personal', id::text FROM m;
INSERT INTO tests.vars SELECT 'inv_t', token FROM public.create_org_invitation(tests.id('org'), 'technician');
INSERT INTO tests.vars SELECT 'inv_a', token FROM public.create_org_invitation(tests.id('org'), 'admin');
INSERT INTO tests.vars SELECT 'inv_k', token FROM public.create_pool_invitation(tests.id('pool'), 'read');
INSERT INTO tests.vars SELECT 'inv_s', token FROM public.create_pool_invitation(tests.id('pool'), 'write');
SELECT tests.login('00000000-0000-0000-0000-0000000000a2');
SELECT public.accept_org_invitation((SELECT v FROM tests.vars WHERE k = 'inv_t'));
SELECT tests.login('00000000-0000-0000-0000-0000000000a3');
SELECT public.accept_org_invitation((SELECT v FROM tests.vars WHERE k = 'inv_a'));
SELECT tests.login('00000000-0000-0000-0000-0000000000a5');
SELECT public.accept_pool_invitation((SELECT v FROM tests.vars WHERE k = 'inv_k'));
SELECT tests.login('00000000-0000-0000-0000-0000000000a6');
SELECT public.accept_pool_invitation((SELECT v FROM tests.vars WHERE k = 'inv_s'));
SELECT tests.login('00000000-0000-0000-0000-0000000000a4');
INSERT INTO tests.vars SELECT 'org_rival', public.create_business_organization('Rival')::text;

-- ── Company stock: permissions ───────────────────────────────────────────────
SELECT tests.login('00000000-0000-0000-0000-0000000000a3');
WITH p AS (
  INSERT INTO public.products (user_id, organization_id, name, category, unit, quantity, expiration_date, price, price_unit, package_quantity)
  VALUES (auth.uid(), tests.id('org'), 'Cloro empresa', 'chlorine', 'kg', 2, '2099-06-30', 100, 'g', 10000) RETURNING id
) INSERT INTO tests.vars SELECT 'prod', id::text FROM p;
SELECT tests.expect_count('opening lot', 'SELECT 1 FROM public.inventory_lots WHERE quantity = 2', 1);
SELECT tests.expect_count('opening movement', $q$SELECT 1 FROM public.inventory_movements WHERE kind = 'in' AND quantity = 2$q$, 1);
INSERT INTO public.product_dosage_rules (user_id, product_id, name, usage_type, amount, unit, reference_volume_liters)
VALUES (auth.uid(), tests.id('prod'), 'Manutenção', 'maintenance', 10, 'g', 10000);
SELECT tests.expect_error('quantity is not directly writable',
  $q$UPDATE public.products SET quantity = 99$q$, 'permission denied');
SELECT tests.expect_error('organization is fixed',
  $q$UPDATE public.products SET organization_id = NULL$q$, 'permission denied');
SELECT tests.expect_error('no hard delete', 'DELETE FROM public.products', 'permission denied');
SELECT tests.expect_error('lots are not directly writable',
  $q$UPDATE public.inventory_lots SET quantity = 99$q$, 'permission denied');
SELECT tests.expect_error('movements are append-only',
  'DELETE FROM public.inventory_movements', 'permission denied');
SELECT tests.expect_error('unit change with stock',
  $q$UPDATE public.products SET unit = 'g' WHERE id = tests.id('prod')$q$, 'zere o estoque');

SELECT tests.login('00000000-0000-0000-0000-0000000000a2');
SELECT tests.expect_count('tech sees company product', 'SELECT 1 FROM public.products', 1);
SELECT tests.expect_count('tech sees its rules', 'SELECT 1 FROM public.product_dosage_rules', 1);
SELECT tests.expect_affected('tech cannot edit product', $q$UPDATE public.products SET name = 'x'$q$, 0);
SELECT tests.expect_affected('tech cannot delete rules', 'DELETE FROM public.product_dosage_rules', 0);
SELECT tests.expect_error('tech cannot add stock',
  $q$SELECT public.add_stock_entry(tests.id('prod'), 1, 'kg', NULL, NULL, NULL, NULL)$q$, 'sem permissão');
SELECT tests.expect_error('tech cannot adjust',
  $q$SELECT public.adjust_lot((SELECT id FROM public.inventory_lots), 0, 'x')$q$, 'sem permissão');
SELECT tests.expect_error('tech cannot create company product',
  $q$INSERT INTO public.products (user_id, organization_id, name, category, unit)
     VALUES (auth.uid(), tests.id('org'), 'x', 'other', 'g')$q$, 'row-level security');
SELECT tests.expect_error('product in somebody else''s company',
  $q$INSERT INTO public.products (user_id, organization_id, name, category, unit)
     VALUES (auth.uid(), tests.id('org_rival'), 'x', 'other', 'g')$q$, 'row-level security');

-- Outsider (admin of another company), customer and sharer see nothing
DO $$
DECLARE u uuid;
BEGIN
  FOREACH u IN ARRAY ARRAY['00000000-0000-0000-0000-0000000000a4', '00000000-0000-0000-0000-0000000000a5',
                           '00000000-0000-0000-0000-0000000000a6']::uuid[] LOOP
    PERFORM tests.login(u);
    PERFORM tests.expect_count('no company products ' || u, 'SELECT 1 FROM public.products', 0);
    PERFORM tests.expect_count('no lots ' || u, 'SELECT 1 FROM public.inventory_lots', 0);
    PERFORM tests.expect_count('no movements ' || u, 'SELECT 1 FROM public.inventory_movements', 0);
    PERFORM tests.expect_error('no apply ' || u,
      $q$SELECT public.apply_product_usage(tests.id('prod'), 0.1, 'kg', NULL, NULL, NULL, NULL)$q$, 'sem permissão');
  END LOOP;
END $$;

-- ── Lots: entry, FEFO, cost, idempotency ─────────────────────────────────────
SELECT tests.login('00000000-0000-0000-0000-0000000000a1');
-- Soonest valid expiry (R$ 20/kg) and an expired lot (R$ 5/kg)
SELECT public.add_stock_entry(tests.id('prod'), 1, 'kg', ' L1 ', '2099-01-31', 20, '10000000-0000-0000-0000-000000000001');
SELECT public.add_stock_entry(tests.id('prod'), 1, 'kg', 'L1', '2099-01-31', 20, '10000000-0000-0000-0000-000000000001');
SELECT tests.expect_count('entry is idempotent', $q$SELECT 1 FROM public.inventory_lots WHERE lot_code = 'L1'$q$, 1);
SELECT public.add_stock_entry(tests.id('prod'), 1, 'kg', 'VENCIDO', '2020-01-01', 5, NULL);
SELECT tests.expect_error('wrong unit', $q$SELECT public.add_stock_entry(tests.id('prod'), 1, 'g', NULL, NULL, NULL, NULL)$q$, 'Unidade');
SELECT tests.expect_error('entry of zero', $q$SELECT public.add_stock_entry(tests.id('prod'), 0.0001, 'kg', NULL, NULL, NULL, NULL)$q$, 'maior que zero');
SELECT tests.expect_value('quantity = sum of lots', $q$SELECT quantity FROM public.products WHERE id = tests.id('prod')$q$, '4.000');
SELECT tests.expect_value('expiry = latest with stock', $q$SELECT expiration_date FROM public.products WHERE id = tests.id('prod')$q$, '2099-06-30');

SELECT tests.login('00000000-0000-0000-0000-0000000000a2');
SELECT tests.expect_error('company stock without a pool',
  $q$SELECT public.apply_product_usage(tests.id('prod'), 1, 'kg', NULL, NULL, NULL, NULL)$q$, 'piscinas da empresa');
SELECT tests.login('00000000-0000-0000-0000-0000000000a1');
SELECT tests.expect_error('company stock in a personal pool',
  $q$SELECT public.apply_product_usage(tests.id('prod'), 1, 'kg', NULL, tests.id('meas_personal'), NULL, NULL)$q$, 'piscinas da empresa');

-- Plan steps: company product only in the company's pool
INSERT INTO public.treatment_plans (user_id, pool_id, engine_version, ranges_version)
VALUES (auth.uid(), tests.id('pool_personal'), 'v', 'v');
SELECT tests.expect_error('company product in a personal plan',
  $q$INSERT INTO public.treatment_steps (plan_id, position, action, product_name, product_id, recommendation)
     SELECT id, 1, 'add', 'Cloro', tests.id('prod'), '{}' FROM public.treatment_plans$q$, 'row-level security');

-- T works on the pool: visit, then 1.5 kg = 1 kg from L1 (20) + 0.5 kg opening (10/kg from the price) = 25
SELECT tests.login('00000000-0000-0000-0000-0000000000a2');
INSERT INTO public.treatment_plans (user_id, pool_id, engine_version, ranges_version)
VALUES (auth.uid(), tests.id('pool'), 'v', 'v');
SELECT tests.expect_affected('company product in a company plan',
  $q$INSERT INTO public.treatment_steps (plan_id, position, action, product_name, product_id, recommendation)
     SELECT id, 1, 'add', 'Cloro', tests.id('prod'), '{}' FROM public.treatment_plans WHERE pool_id = tests.id('pool')$q$, 1);
INSERT INTO public.service_visits (pool_id, technician_id, scheduled_for, created_by)
VALUES (tests.id('pool'), auth.uid(), now(), auth.uid());
INSERT INTO tests.vars SELECT 'visit', id::text FROM public.service_visits;
UPDATE public.service_visits SET status = 'in_progress', check_in_at = now() - interval '1 hour' WHERE id = tests.id('visit');
SELECT public.apply_product_usage(tests.id('prod'), 1.5, 'kg', 9999, tests.id('meas'), NULL, '20000000-0000-0000-0000-000000000001');
SELECT public.apply_product_usage(tests.id('prod'), 1.5, 'kg', 9999, tests.id('meas'), NULL, '20000000-0000-0000-0000-000000000001');
SELECT tests.expect_value('replay debits once', $q$SELECT quantity FROM public.products WHERE id = tests.id('prod')$q$, '2.500');
SELECT tests.expect_count('one out movement per lot', $q$SELECT 1 FROM public.inventory_movements WHERE kind = 'out'$q$, 2);
SELECT tests.expect_value('valid lot first', $q$SELECT quantity FROM public.inventory_lots WHERE lot_code = 'L1'$q$, '0.000');
SELECT tests.expect_value('cost from the lots, client cost ignored', 'SELECT cost FROM public.product_applications', '25.0000');
SELECT tests.expect_count('attribution stored',
  $q$SELECT 1 FROM public.product_applications
     WHERE company_stock AND organization_id = tests.id('org') AND pool_id = tests.id('pool')$q$, 1);

SELECT tests.login('00000000-0000-0000-0000-0000000000a1');
SELECT tests.expect_error('same step applied by a colleague',
  $q$SELECT public.apply_product_usage(tests.id('prod'), 1.5, 'kg', NULL, tests.id('meas'), NULL, '20000000-0000-0000-0000-000000000001')$q$,
  'Outra pessoa');
SELECT tests.expect_error('not enough stock',
  $q$SELECT public.apply_product_usage(tests.id('prod'), 3, 'kg', NULL, tests.id('meas'), NULL, NULL)$q$, 'insuficiente');
SELECT tests.expect_value('ledger matches stock',
  $q$SELECT sum(m.quantity) - p.quantity FROM public.inventory_movements m JOIN public.products p ON p.id = m.product_id
     WHERE p.id = tests.id('prod') GROUP BY p.quantity$q$, '0.000');

-- Expired lots go last; discarding them needs a reason
SELECT tests.expect_error('adjust without a reason',
  $q$SELECT public.adjust_lot((SELECT id FROM public.inventory_lots WHERE lot_code = 'VENCIDO'), 0, ' ')$q$, 'motivo');
SELECT public.adjust_lot((SELECT id FROM public.inventory_lots WHERE lot_code = 'VENCIDO'), 0, 'Vencido');
SELECT tests.expect_value('discard', $q$SELECT quantity FROM public.products WHERE id = tests.id('prod')$q$, '1.500');
SELECT tests.expect_affected('lot label can be fixed',
  $q$UPDATE public.inventory_lots SET expires_at = '2098-12-31' WHERE lot_code IS NULL$q$, 1);
SELECT tests.expect_value('expiry follows the lot', $q$SELECT expiration_date FROM public.products WHERE id = tests.id('prod')$q$, '2098-12-31');

-- Personal stock: unpriced product → unknown cost (NULL), stop tracking, unit change
INSERT INTO public.products (user_id, name, category, unit, quantity) VALUES (auth.uid(), 'Pessoal', 'other', 'g', 500);
INSERT INTO tests.vars SELECT 'own', id::text FROM public.products WHERE name = 'Pessoal';
SELECT public.apply_product_usage(tests.id('own'), 100, 'g', 5, tests.id('meas_personal'), NULL, NULL);
SELECT tests.expect_count('unknown cost and no company',
  $q$SELECT 1 FROM public.product_applications WHERE product_name = 'Pessoal' AND cost IS NULL AND organization_id IS NULL AND NOT company_stock$q$, 1);
SELECT public.add_stock_entry(tests.id('own'), 100, 'g', NULL, '2020-01-01', 10, NULL);
SELECT public.apply_product_usage(tests.id('own'), 450, 'g', NULL, tests.id('meas_personal'), NULL, NULL);
SELECT tests.expect_count('partly unpriced is NULL, never understated',
  $q$SELECT 1 FROM public.product_applications WHERE quantity_used = 450 AND cost IS NULL$q$, 1);
SELECT tests.login('00000000-0000-0000-0000-0000000000a3');
SELECT tests.expect_count('admin cannot see personal stock', $q$SELECT 1 FROM public.products WHERE name = 'Pessoal'$q$, 0);
-- Someone else's personal product: nobody else applies it (not even the owner's own
-- company admin or technician), and the stock stays as it was
DO $$
DECLARE u uuid;
BEGIN
  FOREACH u IN ARRAY ARRAY['00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a3',
                           '00000000-0000-0000-0000-0000000000a4', '00000000-0000-0000-0000-0000000000a5',
                           '00000000-0000-0000-0000-0000000000a6']::uuid[] LOOP
    PERFORM tests.login(u);
    PERFORM tests.expect_error('no apply of a personal product ' || u,
      $q$SELECT public.apply_product_usage(tests.id('own'), 1, 'g', NULL, NULL, NULL, NULL)$q$, 'sem permissão');
  END LOOP;
END $$;
SELECT tests.login('00000000-0000-0000-0000-0000000000a1');
SELECT tests.expect_count('personal product: only the owner''s applications',
  $q$SELECT 1 FROM public.product_applications WHERE product_id = tests.id('own')$q$, 2);
SELECT tests.expect_value('personal stock unchanged', $q$SELECT quantity FROM public.products WHERE id = tests.id('own')$q$, '50.000');
SELECT tests.login('00000000-0000-0000-0000-0000000000a1');
SELECT public.stop_stock_tracking(tests.id('own'));
SELECT tests.expect_value('not tracked', $q$SELECT quantity FROM public.products WHERE id = tests.id('own')$q$, 'null');
SELECT tests.expect_value('lots emptied', $q$SELECT sum(quantity) FROM public.inventory_lots WHERE product_id = tests.id('own')$q$, '0.000');
SELECT tests.expect_affected('unit change without stock', $q$UPDATE public.products SET unit = 'kg' WHERE id = tests.id('own')$q$, 1);
SELECT tests.expect_error('old lots stay closed',
  $q$SELECT public.adjust_lot((SELECT id FROM public.inventory_lots WHERE product_id = tests.id('own') LIMIT 1), 5, 'x')$q$, 'desativado');
SELECT public.add_stock_entry(tests.id('own'), 2, 'kg', NULL, NULL, NULL, NULL);
SELECT tests.expect_error('lots of the old unit stay closed',
  $q$SELECT public.adjust_lot((SELECT id FROM public.inventory_lots WHERE product_id = tests.id('own') AND unit = 'g' LIMIT 1), 5, 'x')$q$, 'troca de unidade');

-- ── Visit costs ───────────────────────────────────────────────────────────────
INSERT INTO public.org_cost_settings (organization_id, labor_cost_per_hour, visit_fixed_cost) VALUES (tests.id('org'), 40, 15);
SELECT tests.expect_error('finances before the end',
  $q$INSERT INTO public.visit_financials (visit_id, organization_id) VALUES (tests.id('visit'), tests.id('org'))$q$, 'Finalize');

-- The sharer's own product during the visit is not a company cost
SELECT tests.login('00000000-0000-0000-0000-0000000000a6');
INSERT INTO public.products (user_id, name, category, unit, price, price_unit, package_quantity)
VALUES (auth.uid(), 'Do cliente', 'other', 'g', 1000, 'g', 1);
SELECT public.apply_product_usage((SELECT id FROM public.products), 1, 'g', NULL, tests.id('meas'), NULL, NULL);

-- Before the end, T's use is "outside a finished visit"
SELECT tests.login('00000000-0000-0000-0000-0000000000a1');
SELECT tests.expect_value('loose before the end',
  $q$SELECT material_cost FROM public.org_loose_applications(tests.id('org'), now() - interval '1 day', now() + interval '1 day')$q$, '25.0000');

SELECT tests.login('00000000-0000-0000-0000-0000000000a2');
UPDATE public.service_visits SET status = 'done', check_out_at = now() + interval '1 hour' WHERE id = tests.id('visit');
SELECT tests.expect_count('tech sees no finances', 'SELECT 1 FROM public.visit_financials', 0);
SELECT tests.expect_count('tech sees no rates', 'SELECT 1 FROM public.org_cost_settings', 0);
SELECT tests.expect_count('tech sees no audit', 'SELECT 1 FROM public.audit_log', 0);
SELECT tests.expect_count('tech gets no visit costs',
  $q$SELECT 1 FROM public.org_visit_costs(tests.id('org'), now() - interval '1 day', now() + interval '1 day')$q$, 0);
SELECT tests.expect_error('tech cannot add finances',
  $q$INSERT INTO public.visit_financials (visit_id, organization_id) VALUES (tests.id('visit'), tests.id('org'))$q$, '');

-- Overlapping visit that started earlier: the application still counts once
SELECT tests.login('00000000-0000-0000-0000-0000000000a1');
INSERT INTO public.service_visits (pool_id, scheduled_for, status, check_in_at, check_out_at, created_by)
VALUES (tests.id('pool'), now(), 'done', now() - interval '3 hours', now() + interval '1 hour', auth.uid());
SELECT tests.expect_value('counted once, sharer excluded',
  $q$SELECT sum(material_cost) FROM public.org_visit_costs(tests.id('org'), now() - interval '1 day', now() + interval '1 day')$q$, '25.0000');
SELECT tests.expect_value('in the visit that started last',
  $q$SELECT material_cost FROM public.org_visit_costs(tests.id('org'), NULL, NULL, tests.id('visit'))$q$, '25.0000');
SELECT tests.expect_count('nothing loose now',
  $q$SELECT 1 FROM public.org_loose_applications(tests.id('org'), now() - interval '1 day', now() + interval '1 day')$q$, 0);
SELECT tests.expect_count('rates and client copied at the end',
  $q$SELECT 1 FROM public.visit_financials WHERE visit_id = tests.id('visit')
     AND labor_cost_per_hour = 40 AND fixed_cost = 15 AND client_id = tests.id('client') AND price IS NULL$q$, 1);
UPDATE public.org_cost_settings SET labor_cost_per_hour = 80;
SELECT tests.expect_value('new rate does not change the past',
  $q$SELECT labor_cost_per_hour FROM public.org_visit_costs(tests.id('org'), NULL, NULL, tests.id('visit'))$q$, '40.00');
SELECT tests.expect_affected('admin sets the price',
  $q$UPDATE public.visit_financials SET price = 180 WHERE visit_id = tests.id('visit')$q$, 1);
SELECT tests.expect_error('visit of the finances is fixed',
  $q$UPDATE public.visit_financials SET client_id = NULL$q$, 'permission denied');

-- T leaves the team: the cost stays
SELECT public.remove_org_member(tests.id('org'), '00000000-0000-0000-0000-0000000000a2');
SELECT tests.expect_value('cost kept after leaving',
  $q$SELECT material_cost FROM public.org_visit_costs(tests.id('org'), NULL, NULL, tests.id('visit'))$q$, '25.0000');
SELECT tests.login('00000000-0000-0000-0000-0000000000a2');
SELECT tests.expect_count('former tech sees no company stock', 'SELECT 1 FROM public.products', 0);

-- ── Contracts and budgets ────────────────────────────────────────────────────
SELECT tests.login('00000000-0000-0000-0000-0000000000a3');
INSERT INTO public.service_contracts (organization_id, client_id, description, monthly_price, starts_on, created_by)
VALUES (tests.id('org_rival'), tests.id('client'), 'Mensal', 300, '2026-01-01', auth.uid());
SELECT tests.expect_count('contract org comes from the client',
  $q$SELECT 1 FROM public.service_contracts WHERE organization_id = tests.id('org')$q$, 1);
SELECT tests.expect_error('contract price is fixed',
  'UPDATE public.service_contracts SET monthly_price = 1', 'permission denied');
SELECT tests.expect_affected('contract can end', $q$UPDATE public.service_contracts SET ends_on = '2026-06-30'$q$, 1);

INSERT INTO tests.vars SELECT 'budget', public.save_budget(NULL, tests.id('client'), ' Troca de areia ', '2099-12-31', '', 10,
  '[{"kind":"service","description":"Mão de obra","quantity":1.5,"unit_price":100.33},
    {"kind":"product","description":"Areia","quantity":2,"unit_price":50}]')::text;
SELECT tests.expect_value('total computed in SQL (150.50 + 100 - 10)', 'SELECT total FROM public.budgets', '240.50');
SELECT tests.expect_value('total matches the lines',
  'SELECT b.total - (sum(i.line_total) - b.discount) FROM public.budgets b JOIN public.budget_items i ON i.budget_id = b.id GROUP BY b.id', '0.00');
SELECT tests.expect_error('discount above the subtotal',
  $q$SELECT public.save_budget(NULL, tests.id('client'), 'x', NULL, NULL, 51, '[{"kind":"service","description":"a","quantity":1,"unit_price":50}]')$q$, 'desconto');
SELECT tests.expect_error('no items',
  $q$SELECT public.save_budget(NULL, tests.id('client'), 'x', NULL, NULL, 0, '[]')$q$, '1 a 50');
SELECT tests.expect_error('direct total', 'UPDATE public.budgets SET total = 1', 'permission denied');
SELECT tests.expect_error('direct items', 'DELETE FROM public.budget_items', 'permission denied');
SELECT tests.expect_error('draft → done', $q$SELECT public.set_budget_status(tests.id('budget'), 'done')$q$, 'inválida');
SELECT public.save_budget(tests.id('budget'), tests.id('client'), 'Areia', '2099-12-31', NULL, 0,
  '[{"kind":"service","description":"Tudo","quantity":1,"unit_price":200}]');
SELECT tests.expect_count('edit replaces the items', 'SELECT 1 FROM public.budget_items', 1);
SELECT public.set_budget_status(tests.id('budget'), 'sent');
SELECT tests.expect_error('sent budgets are frozen',
  $q$SELECT public.save_budget(tests.id('budget'), tests.id('client'), 'x', NULL, NULL, 0, '[{"kind":"service","description":"a","quantity":1,"unit_price":1}]')$q$, 'rascunhos');
SELECT tests.expect_affected('sent budgets are not deleted', 'DELETE FROM public.budgets', 0);
SELECT public.set_budget_status(tests.id('budget'), 'approved');
SELECT public.set_budget_status(tests.id('budget'), 'done');
SELECT tests.expect_count('done has a date', $q$SELECT 1 FROM public.budgets WHERE status = 'done' AND completed_at IS NOT NULL AND decided_at IS NOT NULL$q$, 1);
INSERT INTO tests.vars SELECT 'budget2', public.save_budget(NULL, tests.id('client'), 'Vencido', '2020-01-01', NULL, 0,
  '[{"kind":"service","description":"a","quantity":1,"unit_price":1}]')::text;
SELECT tests.expect_value('numbers per company', $q$SELECT number FROM public.budgets WHERE id = tests.id('budget2')$q$, '2');
SELECT tests.expect_error('expired budget cannot be sent', $q$SELECT public.set_budget_status(tests.id('budget2'), 'sent')$q$, 'vencido');
SELECT tests.expect_affected('draft can be deleted (items cascade)', $q$DELETE FROM public.budgets WHERE id = tests.id('budget2')$q$, 1);
SELECT tests.expect_error('client with financial history is kept',
  'DELETE FROM public.clients', 'foreign key');

DO $$
DECLARE u uuid;
BEGIN
  FOREACH u IN ARRAY ARRAY['00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a4',
                           '00000000-0000-0000-0000-0000000000a5', '00000000-0000-0000-0000-0000000000a6']::uuid[] LOOP
    PERFORM tests.login(u);
    PERFORM tests.expect_count('no budgets ' || u, 'SELECT 1 FROM public.budgets', 0);
    PERFORM tests.expect_count('no budget items ' || u, 'SELECT 1 FROM public.budget_items', 0);
    PERFORM tests.expect_count('no contracts ' || u, 'SELECT 1 FROM public.service_contracts', 0);
    PERFORM tests.expect_count('no finances ' || u, 'SELECT 1 FROM public.visit_financials', 0);
    PERFORM tests.expect_count('no loose costs ' || u,
      $q$SELECT 1 FROM public.org_loose_applications(tests.id('org'), '2000-01-01', '2100-01-01')$q$, 0);
    PERFORM tests.expect_count('no visit costs ' || u,
      $q$SELECT 1 FROM public.org_visit_costs(tests.id('org'), NULL, NULL, tests.id('visit'))$q$, 0);
    PERFORM tests.expect_error('no budget for this client ' || u,
      $q$SELECT public.save_budget(NULL, tests.id('client'), 'x', NULL, NULL, 0, '[{"kind":"service","description":"a","quantity":1,"unit_price":1}]')$q$,
      'sem permissão');
    PERFORM tests.expect_error('no status change ' || u,
      $q$SELECT public.set_budget_status(tests.id('budget'), 'approved')$q$, 'sem permissão');
    PERFORM tests.expect_error('no contract for this client ' || u,
      $q$INSERT INTO public.service_contracts (organization_id, client_id, description, monthly_price, starts_on, created_by)
         VALUES (tests.id('org'), tests.id('client'), 'x', 1, '2026-01-01', auth.uid())$q$, 'row-level security');
  END LOOP;
END $$;

-- ── Audit log ────────────────────────────────────────────────────────────────
SELECT tests.login('00000000-0000-0000-0000-0000000000a1');
SELECT tests.expect_value('audit stores old and new',
  $q$SELECT diff->'labor_cost_per_hour' FROM public.audit_log WHERE table_name = 'org_cost_settings' AND action = 'UPDATE'$q$, '[40.00, 80.00]');
SELECT tests.expect_count('audit of the team', $q$SELECT 1 FROM public.audit_log
  WHERE table_name = 'memberships' AND action = 'DELETE' AND row_id = '00000000-0000-0000-0000-0000000000a2'$q$, 1);
SELECT tests.expect_count('personal organizations are not audited',
  $q$SELECT 1 FROM public.audit_log WHERE organization_id NOT IN (tests.id('org'))$q$, 0);
SELECT tests.expect_error('audit is append-only', 'DELETE FROM public.audit_log', 'permission denied');

-- ── Budget PDFs ───────────────────────────────────────────────────────────────
RESET ROLE;
INSERT INTO storage.objects (bucket_id, name) VALUES
  ('budget-documents', tests.id('org') || '/b.pdf'), ('budget-documents', 'not-a-uuid/b.pdf');
SET ROLE authenticated;
SELECT tests.login('00000000-0000-0000-0000-0000000000a3');
SELECT tests.expect_count('admin reads budget PDFs', $q$SELECT 1 FROM storage.objects WHERE bucket_id = 'budget-documents'$q$, 1);
SELECT tests.login('00000000-0000-0000-0000-0000000000a1');
SELECT public.set_org_member_role(tests.id('org'), '00000000-0000-0000-0000-0000000000a3', 'technician');
SELECT tests.login('00000000-0000-0000-0000-0000000000a3');
SELECT tests.expect_count('technician does not', $q$SELECT 1 FROM storage.objects WHERE bucket_id = 'budget-documents'$q$, 0);

-- ── Deleting the company (service role) cascades cleanly, audit included ─────
RESET ROLE;
SELECT tests.login(NULL);
DELETE FROM public.organizations WHERE id = tests.id('org');
SELECT tests.expect_count('budgets gone', 'SELECT 1 FROM public.budgets', 0);
SELECT tests.expect_count('audit gone', $q$SELECT 1 FROM public.audit_log WHERE organization_id = tests.id('org')$q$, 0);
