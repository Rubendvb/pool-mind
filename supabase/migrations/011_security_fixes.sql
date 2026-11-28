-- ============================================================
-- 011 — Security fixes for product application logging
--
-- 1. apply_product_usage no longer trusts a caller-supplied user id.
--    It is SECURITY DEFINER (bypasses RLS), so the owner must come from
--    auth.uid(). The old signature let any authenticated user act on
--    another user's products by passing their user_id.
-- 2. Fixed search_path on the SECURITY DEFINER function.
-- 3. EXECUTE restricted to authenticated users.
-- 4. Idempotency key: a double submit returns the existing application
--    instead of debiting stock twice.
-- 5. product_applications becomes append-only for clients: rows are only
--    written through the RPC and can no longer be updated or deleted.
-- 6. products.quantity widened to 3 decimals (unit conversion precision).
-- ============================================================

-- 0. Stock precision -------------------------------------------------------
-- Applications are converted to the product's unit before debiting (e.g. 12 g
-- from a product stocked in kg = 0.012 kg). numeric(10,2) would round that to 0.01.
ALTER TABLE public.products
  ALTER COLUMN quantity TYPE numeric(12,3);

-- 4. Idempotency key ------------------------------------------------------
ALTER TABLE public.product_applications
  ADD COLUMN IF NOT EXISTS idempotency_key uuid;

CREATE UNIQUE INDEX IF NOT EXISTS product_applications_idempotency_idx
  ON public.product_applications (user_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- 1–3. Replace the RPC ----------------------------------------------------
DROP FUNCTION IF EXISTS public.apply_product_usage(uuid, uuid, numeric, text, numeric, uuid, text);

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
  v_user_id  uuid := auth.uid();
  v_product  products%ROWTYPE;
  v_app_id   uuid;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Não autenticado';
  END IF;

  IF p_quantity_used IS NULL OR p_quantity_used <= 0 THEN
    RAISE EXCEPTION 'Quantidade deve ser maior que zero';
  END IF;

  -- Idempotent replay: same key → return the original application
  IF p_idempotency_key IS NOT NULL THEN
    SELECT id INTO v_app_id
    FROM product_applications
    WHERE user_id = v_user_id AND idempotency_key = p_idempotency_key;

    IF FOUND THEN
      RETURN v_app_id;
    END IF;
  END IF;

  -- Measurement (when given) must belong to one of the caller's pools
  IF p_measurement_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM measurements m
    JOIN pools p ON p.id = m.pool_id
    WHERE m.id = p_measurement_id AND p.user_id = v_user_id
  ) THEN
    RAISE EXCEPTION 'Medição não encontrada ou sem permissão';
  END IF;

  -- Lock product row to prevent concurrent race conditions
  SELECT * INTO v_product
  FROM products
  WHERE id = p_product_id AND user_id = v_user_id AND deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Produto não encontrado ou sem permissão';
  END IF;

  -- Quantity must already be expressed in the product's stock unit
  IF p_unit IS DISTINCT FROM v_product.unit THEN
    RAISE EXCEPTION 'Unidade % diferente da unidade do produto (%)', p_unit, v_product.unit;
  END IF;

  -- Check stock when it is tracked (null = unlimited)
  IF v_product.quantity IS NOT NULL THEN
    IF v_product.quantity < p_quantity_used THEN
      RAISE EXCEPTION 'Estoque insuficiente: disponível %, necessário %',
        v_product.quantity, p_quantity_used;
    END IF;

    UPDATE products
       SET quantity = quantity - p_quantity_used
     WHERE id = p_product_id AND user_id = v_user_id;
  END IF;

  INSERT INTO product_applications (
    user_id, product_id, product_name,
    measurement_id, quantity_used, unit,
    cost, applied_at, notes, idempotency_key
  ) VALUES (
    v_user_id, p_product_id, v_product.name,
    p_measurement_id, p_quantity_used, p_unit,
    p_cost, now(), p_notes, p_idempotency_key
  )
  RETURNING id INTO v_app_id;

  RETURN v_app_id;
EXCEPTION
  -- Concurrent double submit with the same key: the other call won the race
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

-- 5. Append-only application log -------------------------------------------
DROP POLICY IF EXISTS "users manage own applications" ON public.product_applications;

CREATE POLICY "applications_select_own"
  ON public.product_applications FOR SELECT
  USING (auth.uid() = user_id);

-- No INSERT/UPDATE/DELETE policies: with RLS enabled, clients cannot write
-- directly. Inserts happen only inside apply_product_usage (SECURITY DEFINER).
