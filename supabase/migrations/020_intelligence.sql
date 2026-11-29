-- ============================================================
-- 020 — Intelligence (Fase 15)
--
-- 1. pools.latitude/longitude/location_label: the pool's CITY, for the weather
--    alerts. Two decimals (~1 km) on purpose: it isn't an address. Optional,
--    all or nothing, and only who manages the pool changes it (pools_update).
-- 2. product_consumption(): use per product for the stock forecast. SECURITY
--    INVOKER, so the RLS of products and inventory_movements applies.
-- Additive and re-runnable.
-- ============================================================

-- 1. City of the pool --------------------------------------------------------------
ALTER TABLE public.pools
  ADD COLUMN IF NOT EXISTS latitude       numeric(4,2) CHECK (latitude BETWEEN -90 AND 90),
  ADD COLUMN IF NOT EXISTS longitude      numeric(5,2) CHECK (longitude BETWEEN -180 AND 180),
  ADD COLUMN IF NOT EXISTS location_label text CHECK (char_length(location_label) BETWEEN 1 AND 120);

ALTER TABLE public.pools DROP CONSTRAINT IF EXISTS pools_location_complete;
ALTER TABLE public.pools ADD CONSTRAINT pools_location_complete
  CHECK (num_nonnulls(latitude, longitude, location_label) IN (0, 3));

-- Column-level UPDATE since migration 017: new columns need their own grant
GRANT UPDATE (latitude, longitude, location_label) ON public.pools TO authenticated;

-- 2. Product use --------------------------------------------------------------------
-- Only movements in the product's current unit. After the tracking was stopped
-- and restarted, the history before the stop is left out: the gap would look
-- like days without use and the forecast would be too long.
CREATE OR REPLACE FUNCTION public.product_consumption(p_days int DEFAULT 90)
RETURNS TABLE (product_id uuid, unit text, consumed numeric, use_days int, tracked_since timestamptz)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public, pg_temp AS $$
  WITH stops AS (
    SELECT m.product_id, max(m.created_at) AS stopped_at
    FROM inventory_movements m
    WHERE m.kind = 'adjust' AND m.reason = 'Controle de estoque desativado'
    GROUP BY m.product_id
  )
  SELECT
    m.product_id,
    p.unit,
    coalesce(-sum(m.quantity) FILTER (WHERE m.kind = 'out' AND m.created_at >= now() - make_interval(days => p_days)), 0),
    (count(DISTINCT (m.created_at AT TIME ZONE 'America/Sao_Paulo')::date)
      FILTER (WHERE m.kind = 'out' AND m.created_at >= now() - make_interval(days => p_days)))::int,
    min(m.created_at)
  FROM inventory_movements m
  JOIN products p ON p.id = m.product_id AND p.unit = m.unit
  LEFT JOIN stops s ON s.product_id = m.product_id
  WHERE p.deleted_at IS NULL
    AND p.quantity > 0
    AND (s.stopped_at IS NULL OR m.created_at > s.stopped_at)
  GROUP BY m.product_id, p.unit;
$$;
REVOKE ALL ON FUNCTION public.product_consumption(int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.product_consumption(int) TO authenticated;

NOTIFY pgrst, 'reload schema';
