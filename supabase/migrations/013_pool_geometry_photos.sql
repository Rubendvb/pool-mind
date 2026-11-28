-- ============================================================
-- 013 — Pool geometry, more linings, measurement photos
--
-- 1. pools.type (lining) accepts azulejo, pastilha, pintura and outro.
--    vinil/fibra keep the lower hardness range in the chemistry engine;
--    every other lining uses the masonry range.
-- 2. Geometry columns: shape, dimensions (m), depth at both ends, a liters
--    adjustment (steps, beach entry…) and the calculated surface area.
--    `volume` stays the source of truth for dosing; it is calculated from the
--    geometry when the shape is not "free".
-- 3. Private Storage bucket for measurement photos. Each user can only touch
--    files under a folder named after their own user id: <uid>/<file>.
--    measurements.image_url stores the object path (not a public URL).
-- ============================================================

-- 1. Linings ----------------------------------------------------------------
ALTER TABLE public.pools DROP CONSTRAINT IF EXISTS pools_type_check;
ALTER TABLE public.pools
  ADD CONSTRAINT pools_type_check
  CHECK (type IN ('vinil', 'fibra', 'alvenaria', 'azulejo', 'pastilha', 'pintura', 'outro'));

-- 2. Geometry ---------------------------------------------------------------
ALTER TABLE public.pools
  ADD COLUMN IF NOT EXISTS shape text NOT NULL DEFAULT 'free'
    CHECK (shape IN ('rectangular', 'square', 'round', 'oval', 'free')),
  ADD COLUMN IF NOT EXISTS length_m      numeric(5,2) CHECK (length_m IS NULL OR length_m > 0),
  ADD COLUMN IF NOT EXISTS width_m       numeric(5,2) CHECK (width_m IS NULL OR width_m > 0),
  ADD COLUMN IF NOT EXISTS diameter_m    numeric(5,2) CHECK (diameter_m IS NULL OR diameter_m > 0),
  ADD COLUMN IF NOT EXISTS depth_min_m   numeric(4,2) CHECK (depth_min_m IS NULL OR depth_min_m > 0),
  ADD COLUMN IF NOT EXISTS depth_max_m   numeric(4,2) CHECK (depth_max_m IS NULL OR depth_max_m > 0),
  ADD COLUMN IF NOT EXISTS volume_adjustment_l integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS surface_area_m2 numeric(7,2) CHECK (surface_area_m2 IS NULL OR surface_area_m2 > 0),
  ADD COLUMN IF NOT EXISTS installed_at  date;

-- 3. Measurement photos -----------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'measurement-photos',
  'measurement-photos',
  false,
  5242880, -- 5 MB
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']
)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "measurement_photos_select_own" ON storage.objects;
DROP POLICY IF EXISTS "measurement_photos_insert_own" ON storage.objects;
DROP POLICY IF EXISTS "measurement_photos_delete_own" ON storage.objects;

CREATE POLICY "measurement_photos_select_own" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'measurement-photos' AND (storage.foldername(name))[1] = auth.uid()::text);

CREATE POLICY "measurement_photos_insert_own" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'measurement-photos' AND (storage.foldername(name))[1] = auth.uid()::text);

CREATE POLICY "measurement_photos_delete_own" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'measurement-photos' AND (storage.foldername(name))[1] = auth.uid()::text);
