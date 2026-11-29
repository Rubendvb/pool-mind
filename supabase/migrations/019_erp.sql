-- ============================================================
-- 019 — ERP (Fase 14)
--
-- 1. Company stock: products.organization_id (NULL = personal, as before).
--    Staff reads the company's products, owners/admins write them. A company
--    product can only be applied to a pool of the same company, by its staff.
-- 2. Lots are the source of truth of tracked stock:
--      products.quantity        = sum of the lots (NULL = not tracked)
--      products.expiration_date = latest expiry among lots with stock (the dose
--                                 engine skips a product only when ALL its stock
--                                 is expired)
--    Both are kept by a trigger on inventory_lots. Clients can't UPDATE
--    products.quantity: it changes only through add_stock_entry, adjust_lot,
--    stop_stock_tracking and apply_product_usage, and each change writes an
--    append-only inventory_movements row. Existing stock gets an opening lot.
-- 3. apply_product_usage: lots by expiry (valid first, expired last); the cost
--    comes from the lots, then from the product price. It is NULL when any part
--    has no price: never understated. p_cost is ignored (kept for the signature).
--    The application keeps pool_id, the company it was a cost for (caller was its
--    staff AT THAT MOMENT) and whether the stock was the company's, so removing
--    somebody from the team doesn't rewrite the past. A sharer's own products
--    are never a company cost.
-- 4. Money is visible to owners/admins only, so it is NOT in service_visits
--    (technicians and customers read that table): service_contracts,
--    org_cost_settings, visit_financials (rates copied when the visit ends),
--    budgets + budget_items (written by save_budget / set_budget_status only).
-- 5. org_visit_costs / org_loose_applications: each application counts once.
-- 6. audit_log for the financial tables and the team (append-only).
-- 7. Private bucket budget-documents (<organization_id>/<budget_id>.pdf), admins.
-- Additive and re-runnable.
-- ============================================================

-- 1. Company products -----------------------------------------------------------
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS organization_id uuid REFERENCES public.organizations ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS min_quantity    numeric(12,3) CHECK (min_quantity >= 0);

CREATE INDEX IF NOT EXISTS products_org_idx ON public.products (organization_id, name)
  WHERE organization_id IS NOT NULL AND deleted_at IS NULL;

CREATE OR REPLACE FUNCTION public.can_read_product(p_product_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM products p WHERE p.id = p_product_id
      AND CASE WHEN p.organization_id IS NULL THEN p.user_id = auth.uid()
               ELSE public.is_org_staff(p.organization_id) END
  );
$$;

CREATE OR REPLACE FUNCTION public.can_manage_product(p_product_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM products p WHERE p.id = p_product_id
      AND CASE WHEN p.organization_id IS NULL THEN p.user_id = auth.uid()
               ELSE public.is_org_admin(p.organization_id) END
  );
$$;

-- Own products anywhere; company products only in the company's pools
CREATE OR REPLACE FUNCTION public.can_use_product_in_pool(p_product_id uuid, p_pool_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM products p WHERE p.id = p_product_id
      AND CASE WHEN p.organization_id IS NULL THEN p.user_id = auth.uid()
               ELSE public.is_org_staff(p.organization_id) AND EXISTS (
                 SELECT 1 FROM pools po WHERE po.id = p_pool_id AND po.organization_id = p.organization_id)
          END
  );
$$;

REVOKE ALL ON FUNCTION public.can_read_product(uuid)                FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.can_manage_product(uuid)              FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.can_use_product_in_pool(uuid, uuid)   FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_read_product(uuid)              TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_manage_product(uuid)            TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_use_product_in_pool(uuid, uuid) TO authenticated;

DROP POLICY IF EXISTS "users manage own products" ON public.products;
DROP POLICY IF EXISTS "products_select" ON public.products;
DROP POLICY IF EXISTS "products_insert" ON public.products;
DROP POLICY IF EXISTS "products_update" ON public.products;
CREATE POLICY "products_select" ON public.products FOR SELECT USING (
  CASE WHEN organization_id IS NULL THEN auth.uid() = user_id ELSE public.is_org_staff(organization_id) END
);
CREATE POLICY "products_insert" ON public.products FOR INSERT WITH CHECK (
  auth.uid() = user_id
  AND (organization_id IS NULL
       OR (public.is_business_org(organization_id) AND public.is_org_admin(organization_id)))
);
CREATE POLICY "products_update" ON public.products FOR UPDATE
  USING (CASE WHEN organization_id IS NULL THEN auth.uid() = user_id ELSE public.is_org_admin(organization_id) END)
  WITH CHECK (CASE WHEN organization_id IS NULL THEN auth.uid() = user_id ELSE public.is_org_admin(organization_id) END);

-- No DELETE (the app soft-deletes; a hard delete would erase the movements).
-- Keep the list in sync with PRODUCT_UPDATABLE_COLUMNS (src/lib/validation/schemas.ts).
REVOKE UPDATE, DELETE ON public.products FROM authenticated, anon;
GRANT UPDATE (name, category, manufacturer, concentration, unit, expiration_date, notes, is_active,
              dosage_reference_amount, dosage_reference_liters, dosage_effect_value, dosage_effect_type,
              price, price_unit, package_quantity, catalog_key, min_quantity, deleted_at)
  ON public.products TO authenticated;

-- Dosage rules follow their product
DROP POLICY IF EXISTS "users_own_dosage_rules" ON public.product_dosage_rules;
DROP POLICY IF EXISTS "dosage_rules_select" ON public.product_dosage_rules;
DROP POLICY IF EXISTS "dosage_rules_insert" ON public.product_dosage_rules;
DROP POLICY IF EXISTS "dosage_rules_update" ON public.product_dosage_rules;
DROP POLICY IF EXISTS "dosage_rules_delete" ON public.product_dosage_rules;
CREATE POLICY "dosage_rules_select" ON public.product_dosage_rules
  FOR SELECT USING (public.can_read_product(product_id));
CREATE POLICY "dosage_rules_insert" ON public.product_dosage_rules
  FOR INSERT WITH CHECK (auth.uid() = user_id AND public.can_manage_product(product_id));
CREATE POLICY "dosage_rules_update" ON public.product_dosage_rules
  FOR UPDATE USING (public.can_manage_product(product_id)) WITH CHECK (public.can_manage_product(product_id));
CREATE POLICY "dosage_rules_delete" ON public.product_dosage_rules
  FOR DELETE USING (public.can_manage_product(product_id));

-- Plan steps may point at the company's products (company pools only)
DROP POLICY IF EXISTS "treatment_steps_insert" ON public.treatment_steps;
CREATE POLICY "treatment_steps_insert" ON public.treatment_steps
  FOR INSERT WITH CHECK (
    status = 'pending'
    AND EXISTS (
      SELECT 1 FROM public.treatment_plans tp
      WHERE tp.id = plan_id AND tp.user_id = auth.uid() AND tp.status = 'active'
        AND public.can_write_pool(tp.pool_id)
        AND (product_id IS NULL OR public.can_use_product_in_pool(product_id, tp.pool_id))
    )
  );

-- 2. Lots and movements ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.inventory_lots (
  id               uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id       uuid          NOT NULL REFERENCES public.products ON DELETE CASCADE,
  lot_code         text          CHECK (char_length(lot_code) <= 60),
  expires_at       date,
  unit             text          NOT NULL,
  initial_quantity numeric(12,3) NOT NULL CHECK (initial_quantity > 0),
  quantity         numeric(12,3) NOT NULL CHECK (quantity >= 0),
  -- BRL per `unit`; NULL = use the product price at the moment of use
  unit_cost        numeric(14,6) CHECK (unit_cost >= 0),
  created_by       uuid          REFERENCES auth.users ON DELETE SET NULL,
  created_at       timestamptz   NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS inventory_lots_product_idx ON public.inventory_lots (product_id, expires_at);

CREATE TABLE IF NOT EXISTS public.inventory_movements (
  id              uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id      uuid          NOT NULL REFERENCES public.products ON DELETE CASCADE,
  lot_id          uuid          NOT NULL REFERENCES public.inventory_lots ON DELETE CASCADE,
  kind            text          NOT NULL CHECK (kind IN ('in', 'out', 'adjust')),
  -- Signed: + enters, − leaves
  quantity        numeric(12,3) NOT NULL,
  unit            text          NOT NULL,
  reason          text          CHECK (char_length(reason) <= 200),
  application_id  uuid          REFERENCES public.product_applications ON DELETE SET NULL,
  idempotency_key uuid,
  created_by      uuid          REFERENCES auth.users ON DELETE SET NULL,
  created_at      timestamptz   NOT NULL DEFAULT now(),
  CHECK ((kind = 'in' AND quantity > 0) OR (kind = 'out' AND quantity < 0) OR (kind = 'adjust' AND quantity <> 0))
);
CREATE INDEX IF NOT EXISTS inventory_movements_product_idx ON public.inventory_movements (product_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS inventory_movements_idempotency_idx
  ON public.inventory_movements (product_id, idempotency_key) WHERE idempotency_key IS NOT NULL;

ALTER TABLE public.inventory_lots      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_movements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "inventory_lots_select" ON public.inventory_lots;
DROP POLICY IF EXISTS "inventory_lots_update" ON public.inventory_lots;
CREATE POLICY "inventory_lots_select" ON public.inventory_lots
  FOR SELECT USING (public.can_read_product(product_id));
-- Only the label data (column grants below); quantities change through the functions
CREATE POLICY "inventory_lots_update" ON public.inventory_lots
  FOR UPDATE USING (public.can_manage_product(product_id)) WITH CHECK (public.can_manage_product(product_id));
REVOKE INSERT, UPDATE, DELETE ON public.inventory_lots FROM authenticated, anon;
GRANT UPDATE (lot_code, expires_at) ON public.inventory_lots TO authenticated;

DROP POLICY IF EXISTS "inventory_movements_select" ON public.inventory_movements;
CREATE POLICY "inventory_movements_select" ON public.inventory_movements
  FOR SELECT USING (public.can_read_product(product_id));
REVOKE INSERT, UPDATE, DELETE ON public.inventory_movements FROM authenticated, anon;

-- products.quantity / expiration_date mirror the lots
CREATE OR REPLACE FUNCTION public.inventory_lots_sync_product()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  UPDATE products p
     SET quantity = (SELECT coalesce(sum(l.quantity), 0) FROM inventory_lots l WHERE l.product_id = NEW.product_id),
         -- Kept as it was when there is no stock left
         expiration_date = CASE
           WHEN NOT EXISTS (SELECT 1 FROM inventory_lots l WHERE l.product_id = NEW.product_id AND l.quantity > 0)
             THEN p.expiration_date
           WHEN EXISTS (SELECT 1 FROM inventory_lots l
                        WHERE l.product_id = NEW.product_id AND l.quantity > 0 AND l.expires_at IS NULL)
             THEN NULL
           ELSE (SELECT max(l.expires_at) FROM inventory_lots l WHERE l.product_id = NEW.product_id AND l.quantity > 0)
         END
   WHERE p.id = NEW.product_id;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.inventory_lots_sync_product() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_inventory_lots_sync ON public.inventory_lots;
CREATE TRIGGER trg_inventory_lots_sync
  AFTER INSERT OR UPDATE OF quantity, expires_at ON public.inventory_lots
  FOR EACH ROW EXECUTE FUNCTION public.inventory_lots_sync_product();

-- A product created with stock gets its opening lot
CREATE OR REPLACE FUNCTION public.products_opening_lot()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_lot uuid;
BEGIN
  IF NEW.quantity > 0 THEN
    INSERT INTO inventory_lots (product_id, expires_at, unit, initial_quantity, quantity, created_by)
    VALUES (NEW.id, NEW.expiration_date, NEW.unit, NEW.quantity, NEW.quantity, NEW.user_id)
    RETURNING id INTO v_lot;
    INSERT INTO inventory_movements (product_id, lot_id, kind, quantity, unit, reason, created_by)
    VALUES (NEW.id, v_lot, 'in', NEW.quantity, NEW.unit, 'Estoque inicial', NEW.user_id);
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.products_opening_lot() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_products_opening_lot ON public.products;
CREATE TRIGGER trg_products_opening_lot
  AFTER INSERT ON public.products
  FOR EACH ROW EXECUTE FUNCTION public.products_opening_lot();

-- A new unit would silently change what the remaining stock means
CREATE OR REPLACE FUNCTION public.products_check_unit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.unit IS DISTINCT FROM OLD.unit AND coalesce(OLD.quantity, 0) <> 0 THEN
    RAISE EXCEPTION 'Para trocar a unidade, zere o estoque primeiro (conte os lotes como 0) e registre a entrada de novo';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.products_check_unit() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_products_check_unit ON public.products;
CREATE TRIGGER trg_products_check_unit
  BEFORE UPDATE OF unit ON public.products
  FOR EACH ROW EXECUTE FUNCTION public.products_check_unit();

-- Backfill: opening lot for the stock that already exists
WITH opening AS (
  INSERT INTO public.inventory_lots (product_id, expires_at, unit, initial_quantity, quantity, created_by)
  SELECT p.id, p.expiration_date, p.unit, p.quantity, p.quantity, p.user_id
  FROM public.products p
  WHERE p.quantity > 0 AND NOT EXISTS (SELECT 1 FROM public.inventory_lots l WHERE l.product_id = p.id)
  RETURNING id, product_id, quantity, unit, created_by
)
INSERT INTO public.inventory_movements (product_id, lot_id, kind, quantity, unit, reason, created_by)
SELECT product_id, id, 'in', quantity, unit, 'Estoque inicial', created_by FROM opening;

-- BRL per stock unit from the product's package price (NULL = unknown)
CREATE OR REPLACE FUNCTION public.product_unit_cost(p_product_id uuid)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT CASE
    WHEN price > 0 AND package_quantity > 0 AND (
      (unit IN ('g', 'kg') AND price_unit IN ('g', 'kg')) OR (unit IN ('ml', 'L') AND price_unit IN ('ml', 'L'))
    )
    THEN price / (package_quantity * CASE WHEN price_unit IN ('kg', 'L') THEN 1000 ELSE 1 END)
         * CASE WHEN unit IN ('kg', 'L') THEN 1000 ELSE 1 END
  END
  FROM products WHERE id = p_product_id;
$$;
REVOKE ALL ON FUNCTION public.product_unit_cost(uuid) FROM PUBLIC, anon, authenticated;

-- Purchase: creates a lot. Quantity in the product's unit; p_total_cost = amount paid
CREATE OR REPLACE FUNCTION public.add_stock_entry(
  p_product_id      uuid,
  p_quantity        numeric,
  p_unit            text,
  p_lot_code        text,
  p_expires_at      date,
  p_total_cost      numeric,
  p_idempotency_key uuid
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_product products%ROWTYPE;
  v_qty     numeric(12,3) := round(p_quantity, 3);
  v_lot     uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Não autenticado';
  END IF;
  IF NOT public.can_manage_product(p_product_id) THEN
    RAISE EXCEPTION 'Produto não encontrado ou sem permissão';
  END IF;
  IF v_qty IS NULL OR v_qty <= 0 THEN
    RAISE EXCEPTION 'Quantidade deve ser maior que zero';
  END IF;
  IF p_total_cost < 0 THEN
    RAISE EXCEPTION 'Custo inválido';
  END IF;

  SELECT * INTO v_product FROM products WHERE id = p_product_id AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Produto não encontrado ou sem permissão';
  END IF;
  IF p_unit IS DISTINCT FROM v_product.unit THEN
    RAISE EXCEPTION 'Unidade % diferente da unidade do produto (%)', p_unit, v_product.unit;
  END IF;

  -- The product row is locked, so a repeated submit waits and finds the first one
  IF p_idempotency_key IS NOT NULL THEN
    SELECT lot_id INTO v_lot FROM inventory_movements
    WHERE product_id = p_product_id AND idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN v_lot;
    END IF;
  END IF;

  INSERT INTO inventory_lots (product_id, lot_code, expires_at, unit, initial_quantity, quantity, unit_cost, created_by)
  VALUES (p_product_id, nullif(btrim(p_lot_code), ''), p_expires_at, v_product.unit, v_qty, v_qty,
          p_total_cost / v_qty, auth.uid())
  RETURNING id INTO v_lot;
  INSERT INTO inventory_movements (product_id, lot_id, kind, quantity, unit, reason, idempotency_key, created_by)
  VALUES (p_product_id, v_lot, 'in', v_qty, v_product.unit, 'Entrada', p_idempotency_key, auth.uid());
  RETURN v_lot;
END;
$$;

-- Physical count or write-off: sets what is left in one lot
CREATE OR REPLACE FUNCTION public.adjust_lot(p_lot_id uuid, p_counted numeric, p_reason text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_product products%ROWTYPE;
  v_lot     inventory_lots%ROWTYPE;
  v_counted numeric(12,3) := round(p_counted, 3);
  v_pid     uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Não autenticado';
  END IF;
  SELECT product_id INTO v_pid FROM inventory_lots WHERE id = p_lot_id;
  IF v_pid IS NULL OR NOT public.can_manage_product(v_pid) THEN
    RAISE EXCEPTION 'Lote não encontrado ou sem permissão';
  END IF;
  IF v_counted IS NULL OR v_counted < 0 THEN
    RAISE EXCEPTION 'Quantidade contada inválida';
  END IF;
  IF char_length(btrim(coalesce(p_reason, ''))) NOT BETWEEN 1 AND 200 THEN
    RAISE EXCEPTION 'Informe o motivo do ajuste';
  END IF;

  -- Same lock order as apply_product_usage: product, then lot
  SELECT * INTO v_product FROM products WHERE id = v_pid AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Lote não encontrado ou sem permissão';
  END IF;
  IF v_product.quantity IS NULL THEN
    RAISE EXCEPTION 'O controle de estoque deste produto está desativado: registre uma entrada';
  END IF;
  SELECT * INTO v_lot FROM inventory_lots WHERE id = p_lot_id FOR UPDATE;
  IF v_lot.unit <> v_product.unit THEN
    RAISE EXCEPTION 'Este lote é de antes da troca de unidade: registre uma nova entrada';
  END IF;
  IF v_counted = v_lot.quantity THEN
    RETURN;
  END IF;

  INSERT INTO inventory_movements (product_id, lot_id, kind, quantity, unit, reason, created_by)
  VALUES (v_pid, p_lot_id, 'adjust', v_counted - v_lot.quantity, v_lot.unit, btrim(p_reason), auth.uid());
  UPDATE inventory_lots SET quantity = v_counted WHERE id = p_lot_id;
END;
$$;

-- Back to "not tracked" (quantity NULL): empties the lots, keeping the history
CREATE OR REPLACE FUNCTION public.stop_stock_tracking(p_product_id uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Não autenticado';
  END IF;
  IF NOT public.can_manage_product(p_product_id) THEN
    RAISE EXCEPTION 'Produto não encontrado ou sem permissão';
  END IF;
  PERFORM 1 FROM products WHERE id = p_product_id AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Produto não encontrado ou sem permissão';
  END IF;
  INSERT INTO inventory_movements (product_id, lot_id, kind, quantity, unit, reason, created_by)
  SELECT product_id, id, 'adjust', -quantity, unit, 'Controle de estoque desativado', auth.uid()
  FROM inventory_lots WHERE product_id = p_product_id AND quantity > 0;
  UPDATE inventory_lots SET quantity = 0 WHERE product_id = p_product_id AND quantity > 0;
  UPDATE products SET quantity = NULL WHERE id = p_product_id;
END;
$$;

REVOKE ALL ON FUNCTION public.add_stock_entry(uuid, numeric, text, text, date, numeric, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.adjust_lot(uuid, numeric, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.stop_stock_tracking(uuid)       FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_stock_entry(uuid, numeric, text, text, date, numeric, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.adjust_lot(uuid, numeric, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.stop_stock_tracking(uuid)       TO authenticated;

-- 3. Applications -----------------------------------------------------------------
-- The columns and their backfill run only once: a second run must not attribute
-- new applications with whatever the team is by then.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'product_applications' AND column_name = 'company_stock'
  ) THEN
    ALTER TABLE public.product_applications
      ADD COLUMN pool_id         uuid REFERENCES public.pools ON DELETE SET NULL,
      -- Company this application was a cost for (NULL = personal)
      ADD COLUMN organization_id uuid REFERENCES public.organizations ON DELETE SET NULL,
      -- The product came from the company's stock (not from the person's own)
      ADD COLUMN company_stock   boolean NOT NULL DEFAULT false;

    UPDATE public.product_applications pa
       SET pool_id = m.pool_id
      FROM public.measurements m
     WHERE m.id = pa.measurement_id;

    -- Best effort: today's team
    UPDATE public.product_applications pa
       SET organization_id = po.organization_id
      FROM public.pools po
      JOIN public.organizations o ON o.id = po.organization_id AND o.kind = 'business'
      JOIN public.memberships mb ON mb.organization_id = o.id AND mb.role IN ('owner', 'admin', 'technician')
     WHERE po.id = pa.pool_id AND mb.user_id = pa.user_id;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS product_applications_org_idx
  ON public.product_applications (organization_id, applied_at) WHERE organization_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS product_applications_pool_idx
  ON public.product_applications (pool_id, applied_at) WHERE pool_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.apply_product_usage(
  p_product_id      uuid,
  p_quantity_used   numeric,
  p_unit            text,
  p_cost            numeric,
  p_measurement_id  uuid,
  p_notes           text,
  p_idempotency_key uuid DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id   uuid := auth.uid();
  v_product   products%ROWTYPE;
  v_app_id    uuid;
  v_qty       numeric(10,3) := round(p_quantity_used, 3);
  v_pool      uuid;
  v_pool_org  uuid;
  v_org       uuid;
  v_price     numeric;
  v_cost      numeric := 0;
  v_left      numeric;
  v_take      numeric;
  v_lot       record;
  v_today     date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Não autenticado';
  END IF;

  IF v_qty IS NULL OR v_qty <= 0 THEN
    RAISE EXCEPTION 'Quantidade deve ser maior que zero';
  END IF;

  IF p_idempotency_key IS NOT NULL THEN
    SELECT id INTO v_app_id
    FROM product_applications
    WHERE user_id = v_user_id AND idempotency_key = p_idempotency_key;

    IF FOUND THEN
      RETURN v_app_id;
    END IF;
  END IF;

  IF p_measurement_id IS NOT NULL THEN
    SELECT m.pool_id, po.organization_id INTO v_pool, v_pool_org
    FROM measurements m JOIN pools po ON po.id = m.pool_id
    WHERE m.id = p_measurement_id AND public.can_write_pool(m.pool_id);
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Medição não encontrada ou sem permissão';
    END IF;
    IF public.is_business_org(v_pool_org) AND public.is_org_staff(v_pool_org) THEN
      v_org := v_pool_org;
    END IF;
  END IF;

  -- Permission before the lock: a stranger can't block somebody's product row
  IF NOT public.can_read_product(p_product_id) THEN
    RAISE EXCEPTION 'Produto não encontrado ou sem permissão';
  END IF;
  SELECT * INTO v_product
  FROM products
  WHERE id = p_product_id AND deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Produto não encontrado ou sem permissão';
  END IF;

  IF v_product.organization_id IS NOT NULL THEN
    IF v_org IS DISTINCT FROM v_product.organization_id THEN
      RAISE EXCEPTION 'Produto do estoque da empresa: só pode ser aplicado em piscinas da empresa';
    END IF;
    -- Shared stock: the same plan step applied by two people debits only once
    IF p_idempotency_key IS NOT NULL AND EXISTS (
      SELECT 1 FROM product_applications
      WHERE product_id = p_product_id AND idempotency_key = p_idempotency_key AND user_id <> v_user_id
    ) THEN
      RAISE EXCEPTION 'Outra pessoa da equipe já registrou esta aplicação. Atualize a página.';
    END IF;
  END IF;

  IF p_unit IS DISTINCT FROM v_product.unit THEN
    RAISE EXCEPTION 'Unidade % diferente da unidade do produto (%)', p_unit, v_product.unit;
  END IF;

  IF v_product.quantity IS NOT NULL AND v_product.quantity < v_qty THEN
    RAISE EXCEPTION 'Estoque insuficiente: disponível %, necessário %',
      v_product.quantity, v_qty;
  END IF;

  v_price := public.product_unit_cost(p_product_id);

  INSERT INTO product_applications (
    user_id, product_id, product_name,
    measurement_id, quantity_used, unit,
    cost, applied_at, notes, idempotency_key,
    pool_id, organization_id, company_stock
  ) VALUES (
    v_user_id, p_product_id, v_product.name,
    p_measurement_id, v_qty, p_unit,
    round(v_price * v_qty, 4), now(), p_notes, p_idempotency_key,
    v_pool, v_org, v_product.organization_id IS NOT NULL
  )
  RETURNING id INTO v_app_id;

  IF v_product.quantity IS NOT NULL THEN
    v_left := v_qty;
    FOR v_lot IN
      SELECT id, quantity, unit_cost FROM inventory_lots
      WHERE product_id = p_product_id AND quantity > 0
      ORDER BY (expires_at IS NOT NULL AND expires_at < v_today), expires_at NULLS LAST, created_at, id
    LOOP
      EXIT WHEN v_left <= 0;
      v_take := least(v_left, v_lot.quantity);
      UPDATE inventory_lots SET quantity = quantity - v_take WHERE id = v_lot.id;
      INSERT INTO inventory_movements (product_id, lot_id, kind, quantity, unit, reason, application_id, created_by)
      VALUES (p_product_id, v_lot.id, 'out', -v_take, p_unit, 'Aplicação', v_app_id, v_user_id);
      -- NULL (unknown price) makes the whole cost NULL
      v_cost := v_cost + v_take * coalesce(v_lot.unit_cost, v_price);
      v_left := v_left - v_take;
    END LOOP;
    IF v_left > 0 THEN
      RAISE EXCEPTION 'Estoque dos lotes não confere com o total do produto';
    END IF;
    UPDATE product_applications SET cost = round(v_cost, 4) WHERE id = v_app_id;
  END IF;

  RETURN v_app_id;
EXCEPTION
  WHEN unique_violation THEN
    IF p_idempotency_key IS NOT NULL THEN
      SELECT id INTO v_app_id
      FROM product_applications
      WHERE user_id = v_user_id AND idempotency_key = p_idempotency_key;
      IF FOUND THEN
        RETURN v_app_id;
      END IF;
    END IF;
    RAISE;
END;
$$;

REVOKE ALL ON FUNCTION public.apply_product_usage(uuid, numeric, text, numeric, uuid, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_product_usage(uuid, numeric, text, numeric, uuid, text, uuid) TO authenticated;

-- 4. Money (owners/admins only) ---------------------------------------------------
-- organization_id comes from the client, never from the app
CREATE OR REPLACE FUNCTION public.set_org_from_client()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  SELECT organization_id INTO NEW.organization_id FROM clients WHERE id = NEW.client_id;
  IF NEW.organization_id IS NULL THEN
    RAISE EXCEPTION 'Cliente não encontrado';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.set_org_from_client() FROM PUBLIC, anon, authenticated;

-- Contracts: the price never changes in place (end it and create another one),
-- so past months keep their revenue. client_id without ON DELETE: a client with
-- financial history can be archived, not deleted.
CREATE TABLE IF NOT EXISTS public.service_contracts (
  id              uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid          NOT NULL REFERENCES public.organizations ON DELETE CASCADE,
  client_id       uuid          NOT NULL REFERENCES public.clients,
  description     text          NOT NULL CHECK (char_length(description) BETWEEN 1 AND 200),
  monthly_price   numeric(12,2) NOT NULL CHECK (monthly_price > 0),
  starts_on       date          NOT NULL,
  ends_on         date,
  created_by      uuid          REFERENCES auth.users ON DELETE SET NULL,
  created_at      timestamptz   NOT NULL DEFAULT now(),
  CHECK (ends_on IS NULL OR ends_on >= starts_on)
);
CREATE INDEX IF NOT EXISTS service_contracts_org_idx    ON public.service_contracts (organization_id, starts_on);
CREATE INDEX IF NOT EXISTS service_contracts_client_idx ON public.service_contracts (client_id);

DROP TRIGGER IF EXISTS trg_service_contracts_set_org ON public.service_contracts;
CREATE TRIGGER trg_service_contracts_set_org
  BEFORE INSERT ON public.service_contracts
  FOR EACH ROW EXECUTE FUNCTION public.set_org_from_client();

ALTER TABLE public.service_contracts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "service_contracts_select" ON public.service_contracts;
DROP POLICY IF EXISTS "service_contracts_insert" ON public.service_contracts;
DROP POLICY IF EXISTS "service_contracts_update" ON public.service_contracts;
DROP POLICY IF EXISTS "service_contracts_delete" ON public.service_contracts;
CREATE POLICY "service_contracts_select" ON public.service_contracts
  FOR SELECT USING (public.is_org_admin(organization_id));
CREATE POLICY "service_contracts_insert" ON public.service_contracts
  FOR INSERT WITH CHECK (auth.uid() = created_by AND public.is_org_admin(organization_id));
CREATE POLICY "service_contracts_update" ON public.service_contracts
  FOR UPDATE USING (public.is_org_admin(organization_id)) WITH CHECK (public.is_org_admin(organization_id));
CREATE POLICY "service_contracts_delete" ON public.service_contracts
  FOR DELETE USING (public.is_org_admin(organization_id));
REVOKE UPDATE ON public.service_contracts FROM authenticated, anon;
GRANT UPDATE (description, ends_on) ON public.service_contracts TO authenticated;

-- Default rates, copied to each visit when it ends. NULL = not configured (never guessed)
CREATE TABLE IF NOT EXISTS public.org_cost_settings (
  organization_id     uuid          PRIMARY KEY REFERENCES public.organizations ON DELETE CASCADE,
  labor_cost_per_hour numeric(10,2) CHECK (labor_cost_per_hour >= 0),
  visit_fixed_cost    numeric(10,2) CHECK (visit_fixed_cost >= 0),
  updated_at          timestamptz   NOT NULL DEFAULT now()
);

ALTER TABLE public.org_cost_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "org_cost_settings_select" ON public.org_cost_settings;
DROP POLICY IF EXISTS "org_cost_settings_insert" ON public.org_cost_settings;
DROP POLICY IF EXISTS "org_cost_settings_update" ON public.org_cost_settings;
CREATE POLICY "org_cost_settings_select" ON public.org_cost_settings
  FOR SELECT USING (public.is_org_admin(organization_id));
CREATE POLICY "org_cost_settings_insert" ON public.org_cost_settings
  FOR INSERT WITH CHECK (public.is_business_org(organization_id) AND public.is_org_admin(organization_id));
CREATE POLICY "org_cost_settings_update" ON public.org_cost_settings
  FOR UPDATE USING (public.is_org_admin(organization_id)) WITH CHECK (public.is_org_admin(organization_id));
REVOKE UPDATE, DELETE ON public.org_cost_settings FROM authenticated, anon;
GRANT UPDATE (labor_cost_per_hour, visit_fixed_cost, updated_at) ON public.org_cost_settings TO authenticated;

CREATE TABLE IF NOT EXISTS public.visit_financials (
  visit_id            uuid          PRIMARY KEY REFERENCES public.service_visits ON DELETE CASCADE,
  organization_id     uuid          NOT NULL REFERENCES public.organizations ON DELETE CASCADE,
  -- Client at the moment the visit ended (the pool may move to another one later)
  client_id           uuid          REFERENCES public.clients,
  -- One-off price charged for this visit (NULL = covered by contract/budget or not informed)
  price               numeric(12,2) CHECK (price >= 0),
  labor_cost_per_hour numeric(10,2) CHECK (labor_cost_per_hour >= 0),
  fixed_cost          numeric(10,2) CHECK (fixed_cost >= 0),
  other_cost          numeric(12,2) NOT NULL DEFAULT 0 CHECK (other_cost >= 0),
  notes               text          CHECK (char_length(notes) <= 1000),
  created_at          timestamptz   NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS visit_financials_org_idx ON public.visit_financials (organization_id);

-- Company and client come from the visit
CREATE OR REPLACE FUNCTION public.visit_financials_fill()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_status text;
BEGIN
  SELECT v.organization_id, v.status, pr.client_id
    INTO NEW.organization_id, v_status, NEW.client_id
  FROM service_visits v
  JOIN pools po ON po.id = v.pool_id
  LEFT JOIN properties pr ON pr.id = po.property_id
  WHERE v.id = NEW.visit_id;
  IF v_status IS DISTINCT FROM 'done' THEN
    RAISE EXCEPTION 'Finalize o atendimento antes de informar preço e custos';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.visit_financials_fill() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_visit_financials_fill ON public.visit_financials;
CREATE TRIGGER trg_visit_financials_fill
  BEFORE INSERT ON public.visit_financials
  FOR EACH ROW EXECUTE FUNCTION public.visit_financials_fill();

-- Copies the current rates when a visit ends. Visits finished before this
-- migration have no row: their labor stays "not informed" until an admin fills it.
CREATE OR REPLACE FUNCTION public.service_visits_snapshot_costs()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.status = 'done' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'done') THEN
    INSERT INTO visit_financials (visit_id, organization_id, labor_cost_per_hour, fixed_cost)
    SELECT NEW.id, NEW.organization_id, s.labor_cost_per_hour, s.visit_fixed_cost
    FROM (SELECT 1) one
    LEFT JOIN org_cost_settings s ON s.organization_id = NEW.organization_id
    ON CONFLICT (visit_id) DO NOTHING;
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.service_visits_snapshot_costs() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_service_visits_snapshot_costs ON public.service_visits;
CREATE TRIGGER trg_service_visits_snapshot_costs
  AFTER INSERT OR UPDATE OF status ON public.service_visits
  FOR EACH ROW EXECUTE FUNCTION public.service_visits_snapshot_costs();

ALTER TABLE public.visit_financials ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "visit_financials_select" ON public.visit_financials;
DROP POLICY IF EXISTS "visit_financials_insert" ON public.visit_financials;
DROP POLICY IF EXISTS "visit_financials_update" ON public.visit_financials;
CREATE POLICY "visit_financials_select" ON public.visit_financials
  FOR SELECT USING (public.is_org_admin(organization_id));
CREATE POLICY "visit_financials_insert" ON public.visit_financials
  FOR INSERT WITH CHECK (public.is_org_admin(organization_id));
CREATE POLICY "visit_financials_update" ON public.visit_financials
  FOR UPDATE USING (public.is_org_admin(organization_id)) WITH CHECK (public.is_org_admin(organization_id));
REVOKE UPDATE, DELETE ON public.visit_financials FROM authenticated, anon;
GRANT UPDATE (price, labor_cost_per_hour, fixed_cost, other_cost, notes) ON public.visit_financials TO authenticated;

-- Budgets (quotes). Written only by save_budget / set_budget_status.
CREATE TABLE IF NOT EXISTS public.budgets (
  id              uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid          NOT NULL REFERENCES public.organizations ON DELETE CASCADE,
  client_id       uuid          NOT NULL REFERENCES public.clients,
  number          integer       NOT NULL,
  title           text          NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  status          text          NOT NULL DEFAULT 'draft'
                                CHECK (status IN ('draft', 'sent', 'approved', 'rejected', 'done')),
  valid_until     date,
  notes           text          CHECK (char_length(notes) <= 2000),
  discount        numeric(12,2) NOT NULL DEFAULT 0 CHECK (discount >= 0),
  total           numeric(12,2) NOT NULL CHECK (total >= 0),
  sent_at         timestamptz,
  decided_at      timestamptz,
  completed_at    timestamptz,
  created_by      uuid          REFERENCES auth.users ON DELETE SET NULL,
  created_at      timestamptz   NOT NULL DEFAULT now(),
  UNIQUE (organization_id, number),
  CHECK ((status = 'done') = (completed_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS budgets_client_idx    ON public.budgets (client_id);
CREATE INDEX IF NOT EXISTS budgets_completed_idx ON public.budgets (organization_id, completed_at) WHERE completed_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.budget_items (
  id          uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  budget_id   uuid          NOT NULL REFERENCES public.budgets ON DELETE CASCADE,
  position    integer       NOT NULL,
  kind        text          NOT NULL CHECK (kind IN ('service', 'product')),
  description text          NOT NULL CHECK (char_length(description) BETWEEN 1 AND 200),
  quantity    numeric(10,3) NOT NULL CHECK (quantity > 0),
  unit_price  numeric(12,2) NOT NULL CHECK (unit_price >= 0),
  line_total  numeric(12,2) GENERATED ALWAYS AS (round(quantity * unit_price, 2)) STORED,
  UNIQUE (budget_id, position)
);

ALTER TABLE public.budgets      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.budget_items ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "budgets_select" ON public.budgets;
DROP POLICY IF EXISTS "budgets_delete" ON public.budgets;
DROP POLICY IF EXISTS "budget_items_select" ON public.budget_items;
CREATE POLICY "budgets_select" ON public.budgets FOR SELECT USING (public.is_org_admin(organization_id));
CREATE POLICY "budgets_delete" ON public.budgets
  FOR DELETE USING (status = 'draft' AND public.is_org_admin(organization_id));
CREATE POLICY "budget_items_select" ON public.budget_items FOR SELECT USING (
  EXISTS (SELECT 1 FROM public.budgets b WHERE b.id = budget_id AND public.is_org_admin(b.organization_id))
);
REVOKE INSERT, UPDATE ON public.budgets FROM authenticated, anon;
REVOKE INSERT, UPDATE, DELETE ON public.budget_items FROM authenticated, anon;

-- Creates (p_budget_id NULL) or rewrites a draft, header and items together.
-- The total is computed here. p_items: [{kind, description, quantity, unit_price}]
CREATE OR REPLACE FUNCTION public.save_budget(
  p_budget_id   uuid,
  p_client_id   uuid,
  p_title       text,
  p_valid_until date,
  p_notes       text,
  p_discount    numeric,
  p_items       jsonb
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_budget   budgets%ROWTYPE;
  v_org      uuid;
  v_id       uuid;
  v_count    integer;
  v_discount numeric(12,2) := coalesce(p_discount, 0);
  v_subtotal numeric;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Não autenticado';
  END IF;

  IF p_budget_id IS NULL THEN
    SELECT organization_id INTO v_org FROM clients WHERE id = p_client_id;
  ELSE
    SELECT organization_id INTO v_org FROM budgets WHERE id = p_budget_id;
  END IF;
  IF v_org IS NULL OR NOT public.is_org_admin(v_org) THEN
    RAISE EXCEPTION 'Orçamento ou cliente não encontrado, ou sem permissão';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) NOT BETWEEN 1 AND 50 THEN
    RAISE EXCEPTION 'O orçamento precisa ter de 1 a 50 itens';
  END IF;
  -- Same rounding as budget_items (columns first, then the line)
  SELECT sum(round(i.quantity::numeric(10,3) * i.unit_price::numeric(12,2), 2)) INTO v_subtotal
  FROM jsonb_to_recordset(p_items) AS i(quantity numeric, unit_price numeric);
  IF v_discount < 0 OR v_discount > coalesce(v_subtotal, 0) THEN
    RAISE EXCEPTION 'O desconto não pode ser maior que o total dos itens';
  END IF;

  IF p_budget_id IS NULL THEN
    -- One number per company: serialized by locking the company's row
    PERFORM 1 FROM organizations WHERE id = v_org FOR UPDATE;
    INSERT INTO budgets (organization_id, client_id, number, title, valid_until, notes, discount, total, created_by)
    VALUES (v_org, p_client_id,
            (SELECT coalesce(max(number), 0) + 1 FROM budgets WHERE organization_id = v_org),
            btrim(p_title), p_valid_until, nullif(btrim(p_notes), ''), v_discount, v_subtotal - v_discount, auth.uid())
    RETURNING id INTO v_id;
  ELSE
    SELECT * INTO v_budget FROM budgets WHERE id = p_budget_id FOR UPDATE;
    IF v_budget.status IS DISTINCT FROM 'draft' THEN
      RAISE EXCEPTION 'Só rascunhos podem ser editados. Reabra o orçamento primeiro.';
    END IF;
    IF p_client_id IS DISTINCT FROM v_budget.client_id THEN
      RAISE EXCEPTION 'O cliente do orçamento não pode ser trocado';
    END IF;
    v_id := v_budget.id;
    UPDATE budgets
       SET title = btrim(p_title), valid_until = p_valid_until, notes = nullif(btrim(p_notes), ''),
           discount = v_discount, total = v_subtotal - v_discount
     WHERE id = v_id;
    DELETE FROM budget_items WHERE budget_id = v_id;
  END IF;

  INSERT INTO budget_items (budget_id, position, kind, description, quantity, unit_price)
  SELECT v_id, t.ord, t.item->>'kind', btrim(t.item->>'description'),
         (t.item->>'quantity')::numeric, (t.item->>'unit_price')::numeric
  FROM jsonb_array_elements(p_items) WITH ORDINALITY AS t(item, ord);
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> jsonb_array_length(p_items) THEN
    RAISE EXCEPTION 'Itens inválidos';
  END IF;
  RETURN v_id;
END;
$$;

-- Keep the transitions in sync with BUDGET_TRANSITIONS (src/lib/erp/budget.ts)
CREATE OR REPLACE FUNCTION public.set_budget_status(p_budget_id uuid, p_status text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_budget budgets%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Não autenticado';
  END IF;
  SELECT * INTO v_budget FROM budgets
  WHERE id = p_budget_id AND public.is_org_admin(organization_id) FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Orçamento não encontrado ou sem permissão';
  END IF;
  IF p_status IS NULL OR NOT (CASE v_budget.status
    WHEN 'draft'    THEN p_status = 'sent'
    WHEN 'sent'     THEN p_status IN ('draft', 'approved', 'rejected')
    WHEN 'approved' THEN p_status IN ('done', 'rejected')
    WHEN 'rejected' THEN p_status = 'draft'
    WHEN 'done'     THEN p_status = 'approved'
    ELSE false
  END) THEN
    RAISE EXCEPTION 'Mudança de situação inválida';
  END IF;
  IF p_status IN ('sent', 'approved') AND v_budget.status IN ('draft', 'sent')
     AND v_budget.valid_until < (now() AT TIME ZONE 'America/Sao_Paulo')::date THEN
    RAISE EXCEPTION 'Orçamento vencido: atualize a validade antes de continuar';
  END IF;

  UPDATE budgets SET
    status       = p_status,
    sent_at      = CASE p_status WHEN 'draft' THEN NULL WHEN 'sent' THEN now() ELSE sent_at END,
    decided_at   = CASE
                     WHEN p_status IN ('draft', 'sent') THEN NULL
                     WHEN p_status = 'done' OR v_budget.status = 'done' THEN decided_at
                     ELSE now()
                   END,
    completed_at = CASE WHEN p_status = 'done' THEN now() END
  WHERE id = p_budget_id;
END;
$$;

REVOKE ALL ON FUNCTION public.save_budget(uuid, uuid, text, date, text, numeric, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_budget_status(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_budget(uuid, uuid, text, date, text, numeric, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_budget_status(uuid, text) TO authenticated;

-- 5. Costs ----------------------------------------------------------------------
-- The one finished visit an application belongs to (NULL = none). With
-- overlapping visits to the same pool, the one that started last wins.
CREATE OR REPLACE FUNCTION public.application_visit(p_org_id uuid, p_pool_id uuid, p_at timestamptz)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT v.id FROM service_visits v
  WHERE v.pool_id = p_pool_id AND v.organization_id = p_org_id AND v.status = 'done'
    AND v.check_in_at <= p_at AND v.check_out_at >= p_at
  ORDER BY v.check_in_at DESC, v.id
  LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.application_visit(uuid, uuid, timestamptz) FROM PUBLIC, anon, authenticated;

-- Finished visits with check-out in [p_from, p_to), or just p_visit_id.
-- material_cost sums only the priced applications; material_unpriced counts the rest.
CREATE OR REPLACE FUNCTION public.org_visit_costs(
  p_org_id uuid, p_from timestamptz, p_to timestamptz, p_visit_id uuid DEFAULT NULL
)
RETURNS TABLE (
  visit_id uuid, pool_id uuid, client_id uuid, technician_id uuid,
  check_in_at timestamptz, check_out_at timestamptz,
  price numeric, labor_cost_per_hour numeric, fixed_cost numeric, other_cost numeric, notes text,
  material_cost numeric, material_count integer, material_unpriced integer
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT v.id, v.pool_id, coalesce(f.client_id, pr.client_id), v.technician_id,
         v.check_in_at, v.check_out_at,
         f.price, f.labor_cost_per_hour, f.fixed_cost, coalesce(f.other_cost, 0), f.notes,
         a.cost, a.n, a.unpriced
  FROM service_visits v
  JOIN pools po ON po.id = v.pool_id
  LEFT JOIN properties pr ON pr.id = po.property_id
  LEFT JOIN visit_financials f ON f.visit_id = v.id
  CROSS JOIN LATERAL (
    SELECT coalesce(sum(pa.cost), 0) AS cost, count(*)::int AS n,
           (count(*) FILTER (WHERE pa.cost IS NULL))::int AS unpriced
    FROM product_applications pa
    WHERE pa.organization_id = v.organization_id AND pa.pool_id = v.pool_id
      AND pa.applied_at BETWEEN v.check_in_at AND v.check_out_at
      AND public.application_visit(pa.organization_id, pa.pool_id, pa.applied_at) = v.id
  ) a
  WHERE v.organization_id = p_org_id
    AND public.is_org_admin(p_org_id)
    AND v.status = 'done'
    AND CASE WHEN p_visit_id IS NULL THEN v.check_out_at >= p_from AND v.check_out_at < p_to
             ELSE v.id = p_visit_id END
  ORDER BY v.check_out_at DESC, v.id;
$$;

-- Company applications outside any finished visit, in [p_from, p_to), by client
CREATE OR REPLACE FUNCTION public.org_loose_applications(p_org_id uuid, p_from timestamptz, p_to timestamptz)
RETURNS TABLE (client_id uuid, material_cost numeric, material_count integer, material_unpriced integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT pr.client_id, coalesce(sum(pa.cost), 0), count(*)::int, (count(*) FILTER (WHERE pa.cost IS NULL))::int
  FROM product_applications pa
  LEFT JOIN pools po ON po.id = pa.pool_id
  LEFT JOIN properties pr ON pr.id = po.property_id
  WHERE pa.organization_id = p_org_id
    AND public.is_org_admin(p_org_id)
    AND pa.applied_at >= p_from AND pa.applied_at < p_to
    AND public.application_visit(pa.organization_id, pa.pool_id, pa.applied_at) IS NULL
  GROUP BY pr.client_id
  ORDER BY pr.client_id;
$$;

REVOKE ALL ON FUNCTION public.org_visit_costs(uuid, timestamptz, timestamptz, uuid)  FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.org_loose_applications(uuid, timestamptz, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.org_visit_costs(uuid, timestamptz, timestamptz, uuid)  TO authenticated;
GRANT EXECUTE ON FUNCTION public.org_loose_applications(uuid, timestamptz, timestamptz) TO authenticated;

-- 6. Audit log --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.audit_log (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid        NOT NULL REFERENCES public.organizations ON DELETE CASCADE,
  actor_id        uuid        REFERENCES auth.users ON DELETE SET NULL,
  table_name      text        NOT NULL,
  row_id          uuid,
  action          text        NOT NULL CHECK (action IN ('INSERT', 'UPDATE', 'DELETE')),
  -- INSERT/DELETE: the row · UPDATE: {column: [old, new]}. Free text (notes) is left out
  diff            jsonb       NOT NULL,
  at              timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_log_org_idx ON public.audit_log (organization_id, at DESC);

ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "audit_log_select" ON public.audit_log;
CREATE POLICY "audit_log_select" ON public.audit_log FOR SELECT USING (public.is_org_admin(organization_id));
REVOKE INSERT, UPDATE, DELETE ON public.audit_log FROM authenticated, anon;

CREATE OR REPLACE FUNCTION public.write_audit_log()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_old  jsonb := CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) - 'notes' END;
  v_new  jsonb := CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) - 'notes' END;
  v_row  jsonb := coalesce(v_new, v_old);
  v_org  uuid  := (v_row->>'organization_id')::uuid;
  v_diff jsonb;
BEGIN
  -- Personal organizations aren't audited. When the company itself is being
  -- deleted its row is already gone: skip, or the foreign key would fail.
  IF NOT public.is_business_org(v_org) THEN
    RETURN NULL;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    SELECT jsonb_object_agg(n.key, jsonb_build_array(v_old->n.key, n.value)) INTO v_diff
    FROM jsonb_each(v_new) n
    WHERE n.value IS DISTINCT FROM v_old->n.key AND n.key <> 'updated_at';
    IF v_diff IS NULL THEN
      RETURN NULL;
    END IF;
  ELSE
    v_diff := v_row;
  END IF;
  INSERT INTO audit_log (organization_id, actor_id, table_name, row_id, action, diff)
  VALUES (v_org, auth.uid(), TG_TABLE_NAME,
          coalesce(v_row->>'id', v_row->>'visit_id', v_row->>'user_id', v_row->>'organization_id')::uuid,
          TG_OP, v_diff);
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.write_audit_log() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['budgets', 'service_contracts', 'visit_financials', 'org_cost_settings', 'memberships'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_audit ON public.%I', t);
    EXECUTE format('CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON public.%I
                    FOR EACH ROW EXECUTE FUNCTION public.write_audit_log()', t);
  END LOOP;
END $$;

-- 7. Budget PDFs --------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('budget-documents', 'budget-documents', false, 5242880, ARRAY['application/pdf'])
ON CONFLICT (id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.is_org_admin_path(p_name text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT CASE
    WHEN split_part(p_name, '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      THEN public.is_org_admin(split_part(p_name, '/', 1)::uuid)
    ELSE false
  END;
$$;
REVOKE ALL ON FUNCTION public.is_org_admin_path(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_org_admin_path(text) TO authenticated;

DROP POLICY IF EXISTS "budget_documents_select" ON storage.objects;
DROP POLICY IF EXISTS "budget_documents_insert" ON storage.objects;
DROP POLICY IF EXISTS "budget_documents_update" ON storage.objects;
DROP POLICY IF EXISTS "budget_documents_delete" ON storage.objects;
CREATE POLICY "budget_documents_select" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'budget-documents' AND public.is_org_admin_path(name));
CREATE POLICY "budget_documents_insert" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'budget-documents' AND public.is_org_admin_path(name));
CREATE POLICY "budget_documents_update" ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'budget-documents' AND public.is_org_admin_path(name))
  WITH CHECK (bucket_id = 'budget-documents' AND public.is_org_admin_path(name));
CREATE POLICY "budget_documents_delete" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'budget-documents' AND public.is_org_admin_path(name));

NOTIFY pgrst, 'reload schema';
