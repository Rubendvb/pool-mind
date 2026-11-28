-- ============================================================
-- 017 — Multi-tenant + pool sharing (Fase 12)
--
-- 1. organizations + memberships. Every user gets a personal organization
--    (backfill + trigger on auth.users) where they are 'owner'. Roles:
--    owner | admin | technician | client. Business organizations and the team
--    UI come in Fase 13; here only the structure and the personal org exist.
-- 2. pools.organization_id (filled by a BEFORE INSERT trigger with the
--    creator's personal org). Only pools get organization_id for now:
--    products, dosage rules, tasks and push subscriptions stay per user
--    (stock belongs to whoever applies it).
-- 3. pool_shares: explicit access to one pool for a user outside the
--    organization ('read' | 'write'). Created only by accepting an invitation.
-- 4. pool_invitations: single-use link with an expiry. Only the SHA-256 of the
--    token is stored; the plain token is returned once by
--    create_pool_invitation and never again.
-- 5. Access is decided by ONE function, pool_access(pool) → 'manage' |
--    'write' | 'read' | NULL:
--      org owner/admin → manage · technician → write · client → read
--      pool_shares.permission → write/read   (the highest one wins)
--    can_read_pool / can_write_pool / can_manage_pool wrap it. They are
--    SECURITY DEFINER so policies on pools/pool_shares/memberships don't
--    recurse into each other.
-- 6. Every pool-scoped policy is rewritten on top of those functions:
--    pools, measurements, treatment_plans/steps, pool_equipment and its logs,
--    photo bucket, apply_product_usage. Reading is for any member; writing
--    (measurements, plans, equipment, logs) needs 'write'; editing/deleting
--    the pool and sharing need 'manage'. Treatment plans are visible to every
--    member: the 4 h acid ↔ chlorine interval is checked across ALL plans of
--    the pool, whoever created them.
-- 7. The CYA estimate reads applications through pool_cya_applications(), a
--    definer function that returns only what the estimate needs (no cost,
--    notes or product ids of other members).
-- Additive and re-runnable: user_id columns stay (author of the row).
-- ============================================================

-- 1. Organizations ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.organizations (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text        NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  kind        text        NOT NULL DEFAULT 'personal' CHECK (kind IN ('personal', 'business')),
  created_by  uuid        REFERENCES auth.users ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- At most one personal organization per user
CREATE UNIQUE INDEX IF NOT EXISTS organizations_one_personal_idx
  ON public.organizations (created_by) WHERE kind = 'personal';

CREATE TABLE IF NOT EXISTS public.memberships (
  organization_id uuid        NOT NULL REFERENCES public.organizations ON DELETE CASCADE,
  user_id         uuid        NOT NULL REFERENCES auth.users ON DELETE CASCADE,
  role            text        NOT NULL CHECK (role IN ('owner', 'admin', 'technician', 'client')),
  created_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, user_id)
);

CREATE INDEX IF NOT EXISTS memberships_user_idx ON public.memberships (user_id);

ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.memberships   ENABLE ROW LEVEL SECURITY;

-- Personal organization of a user (created on demand). Internal: not callable by clients.
CREATE OR REPLACE FUNCTION public.ensure_personal_org(p_user_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_org uuid;
BEGIN
  SELECT id INTO v_org FROM organizations WHERE created_by = p_user_id AND kind = 'personal';
  IF v_org IS NULL THEN
    INSERT INTO organizations (name, kind, created_by)
    VALUES ('Pessoal', 'personal', p_user_id)
    ON CONFLICT (created_by) WHERE kind = 'personal' DO NOTHING
    RETURNING id INTO v_org;
    IF v_org IS NULL THEN -- concurrent insert won
      SELECT id INTO v_org FROM organizations WHERE created_by = p_user_id AND kind = 'personal';
    END IF;
  END IF;
  INSERT INTO memberships (organization_id, user_id, role)
  VALUES (v_org, p_user_id, 'owner')
  ON CONFLICT (organization_id, user_id) DO NOTHING;
  RETURN v_org;
END;
$$;

REVOKE ALL ON FUNCTION public.ensure_personal_org(uuid) FROM PUBLIC, anon, authenticated;

-- New users get their personal organization. Never blocks the signup: if it
-- fails here, the pools trigger creates it on the first pool.
CREATE OR REPLACE FUNCTION public.handle_new_user_org()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  BEGIN
    PERFORM public.ensure_personal_org(NEW.id);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'ensure_personal_org failed for %: %', NEW.id, SQLERRM;
  END;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.handle_new_user_org() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS on_auth_user_created_org ON auth.users;
CREATE TRIGGER on_auth_user_created_org
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user_org();

-- Backfill: every existing user (with or without pools)
SELECT public.ensure_personal_org(u.id) FROM auth.users u;

-- 2. pools.organization_id ----------------------------------------------------
ALTER TABLE public.pools
  ADD COLUMN IF NOT EXISTS organization_id uuid REFERENCES public.organizations ON DELETE CASCADE;

UPDATE public.pools p
   SET organization_id = public.ensure_personal_org(p.user_id)
 WHERE p.organization_id IS NULL;

ALTER TABLE public.pools ALTER COLUMN organization_id SET NOT NULL;

CREATE INDEX IF NOT EXISTS pools_organization_idx ON public.pools (organization_id, created_at);

-- The app never sends organization_id: a new pool goes to the creator's personal org.
CREATE OR REPLACE FUNCTION public.pools_set_organization()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.organization_id IS NULL THEN
    NEW.organization_id := public.ensure_personal_org(NEW.user_id);
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.pools_set_organization() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_pools_set_organization ON public.pools;
CREATE TRIGGER trg_pools_set_organization
  BEFORE INSERT ON public.pools
  FOR EACH ROW EXECUTE FUNCTION public.pools_set_organization();

-- 3. Shares and invitations ---------------------------------------------------
CREATE TABLE IF NOT EXISTS public.pool_shares (
  pool_id     uuid        NOT NULL REFERENCES public.pools ON DELETE CASCADE,
  user_id     uuid        NOT NULL REFERENCES auth.users ON DELETE CASCADE,
  permission  text        NOT NULL CHECK (permission IN ('read', 'write')),
  granted_by  uuid        REFERENCES auth.users ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (pool_id, user_id)
);

CREATE INDEX IF NOT EXISTS pool_shares_user_idx ON public.pool_shares (user_id);

CREATE TABLE IF NOT EXISTS public.pool_invitations (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  pool_id      uuid        NOT NULL REFERENCES public.pools ON DELETE CASCADE,
  token_hash   bytea       NOT NULL UNIQUE,
  permission   text        NOT NULL CHECK (permission IN ('read', 'write')),
  created_by   uuid        REFERENCES auth.users ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL,
  accepted_by  uuid        REFERENCES auth.users ON DELETE SET NULL,
  accepted_at  timestamptz,
  revoked_at   timestamptz,
  CHECK ((accepted_by IS NULL) = (accepted_at IS NULL))
);

CREATE INDEX IF NOT EXISTS pool_invitations_pool_idx ON public.pool_invitations (pool_id, created_at DESC);

ALTER TABLE public.pool_shares      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pool_invitations ENABLE ROW LEVEL SECURITY;

-- 5. Access functions -----------------------------------------------------------
CREATE OR REPLACE FUNCTION public.has_org_role(p_org_id uuid, p_roles text[])
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM memberships
    WHERE organization_id = p_org_id AND user_id = auth.uid() AND role = ANY (p_roles)
  );
$$;

-- Access of any user to a pool (internal: used by pool_access and the photo rule)
CREATE OR REPLACE FUNCTION public.pool_access_of(p_pool_id uuid, p_user_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN 'manage' = ANY (levels) THEN 'manage'
    WHEN 'write'  = ANY (levels) THEN 'write'
    WHEN 'read'   = ANY (levels) THEN 'read'
  END
  FROM (
    SELECT array(
      SELECT CASE m.role
               WHEN 'owner' THEN 'manage'
               WHEN 'admin' THEN 'manage'
               WHEN 'technician' THEN 'write'
               ELSE 'read'
             END
      FROM pools p
      JOIN memberships m ON m.organization_id = p.organization_id
      WHERE p.id = p_pool_id AND m.user_id = p_user_id
      UNION ALL
      SELECT s.permission FROM pool_shares s
      WHERE s.pool_id = p_pool_id AND s.user_id = p_user_id
    ) AS levels
  ) x;
$$;

REVOKE ALL ON FUNCTION public.pool_access_of(uuid, uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.pool_access(p_pool_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT CASE WHEN auth.uid() IS NULL THEN NULL ELSE public.pool_access_of(p_pool_id, auth.uid()) END;
$$;

CREATE OR REPLACE FUNCTION public.can_read_pool(p_pool_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT public.pool_access(p_pool_id) IS NOT NULL;
$$;

CREATE OR REPLACE FUNCTION public.can_write_pool(p_pool_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT coalesce(public.pool_access(p_pool_id) IN ('manage', 'write'), false);
$$;

CREATE OR REPLACE FUNCTION public.can_manage_pool(p_pool_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT coalesce(public.pool_access(p_pool_id) = 'manage', false);
$$;

-- Access to every pool the caller can see, for the UI (one round trip)
CREATE OR REPLACE FUNCTION public.my_pool_access()
RETURNS TABLE (pool_id uuid, access text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p.id, public.pool_access_of(p.id, auth.uid())
  FROM pools p
  WHERE auth.uid() IS NOT NULL
    AND (
      p.organization_id IN (SELECT organization_id FROM memberships WHERE user_id = auth.uid())
      OR p.id IN (SELECT s.pool_id FROM pool_shares s WHERE s.user_id = auth.uid())
    );
$$;

REVOKE ALL ON FUNCTION public.has_org_role(uuid, text[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.pool_access(uuid)          FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.can_read_pool(uuid)        FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.can_write_pool(uuid)       FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.can_manage_pool(uuid)      FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.my_pool_access()           FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_org_role(uuid, text[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pool_access(uuid)          TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_read_pool(uuid)        TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_write_pool(uuid)       TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_manage_pool(uuid)      TO authenticated;
GRANT EXECUTE ON FUNCTION public.my_pool_access()           TO authenticated;

-- Organizations / memberships: read-only for clients in this phase
DROP POLICY IF EXISTS "organizations_select_member" ON public.organizations;
CREATE POLICY "organizations_select_member" ON public.organizations
  FOR SELECT USING (public.has_org_role(id, ARRAY['owner', 'admin', 'technician', 'client']));

DROP POLICY IF EXISTS "memberships_select" ON public.memberships;
CREATE POLICY "memberships_select" ON public.memberships
  FOR SELECT USING (user_id = auth.uid() OR public.has_org_role(organization_id, ARRAY['owner', 'admin']));

REVOKE INSERT, UPDATE, DELETE ON public.organizations, public.memberships FROM authenticated, anon;

-- 6. Policies -------------------------------------------------------------------
-- Pools
DROP POLICY IF EXISTS "pools_own"        ON public.pools;
DROP POLICY IF EXISTS "pools_insert_own" ON public.pools;
DROP POLICY IF EXISTS "pools_update_own" ON public.pools;
DROP POLICY IF EXISTS "pools_delete_own" ON public.pools;
DROP POLICY IF EXISTS "pools_select"     ON public.pools;
DROP POLICY IF EXISTS "pools_insert"     ON public.pools;
DROP POLICY IF EXISTS "pools_update"     ON public.pools;
DROP POLICY IF EXISTS "pools_delete"     ON public.pools;

-- has_org_role on the column itself: in INSERT … RETURNING the new row is not
-- yet visible to can_read_pool (it looks the pool up in its own snapshot)
CREATE POLICY "pools_select" ON public.pools
  FOR SELECT USING (
    public.has_org_role(organization_id, ARRAY['owner', 'admin', 'technician', 'client'])
    OR public.can_read_pool(id)
  );

-- organization_id is set by the trigger before this check runs
CREATE POLICY "pools_insert" ON public.pools
  FOR INSERT WITH CHECK (
    auth.uid() = user_id
    AND public.has_org_role(organization_id, ARRAY['owner', 'admin'])
  );

CREATE POLICY "pools_update" ON public.pools
  FOR UPDATE USING (public.can_manage_pool(id))
  WITH CHECK (public.can_manage_pool(id));

CREATE POLICY "pools_delete" ON public.pools
  FOR DELETE USING (public.can_manage_pool(id));

-- Author and organization are fixed after creation
REVOKE UPDATE ON public.pools FROM authenticated, anon;
GRANT UPDATE (name, volume, type, shape, length_m, width_m, diameter_m, depth_min_m, depth_max_m,
              volume_adjustment_l, surface_area_m2, installed_at)
  ON public.pools TO authenticated;

-- Measurements
DROP POLICY IF EXISTS "measurements_own"        ON public.measurements;
DROP POLICY IF EXISTS "measurements_insert_own" ON public.measurements;
DROP POLICY IF EXISTS "measurements_delete_own" ON public.measurements;
DROP POLICY IF EXISTS "measurements_select"     ON public.measurements;
DROP POLICY IF EXISTS "measurements_insert"     ON public.measurements;
DROP POLICY IF EXISTS "measurements_update"     ON public.measurements;
DROP POLICY IF EXISTS "measurements_delete"     ON public.measurements;

CREATE POLICY "measurements_select" ON public.measurements
  FOR SELECT USING (public.can_read_pool(pool_id));
CREATE POLICY "measurements_insert" ON public.measurements
  FOR INSERT WITH CHECK (public.can_write_pool(pool_id));
CREATE POLICY "measurements_update" ON public.measurements
  FOR UPDATE USING (public.can_write_pool(pool_id)) WITH CHECK (public.can_write_pool(pool_id));
CREATE POLICY "measurements_delete" ON public.measurements
  FOR DELETE USING (public.can_write_pool(pool_id));

-- Treatment plans: every member sees them (safety intervals span all plans)
DROP POLICY IF EXISTS "treatment_plans_select_own" ON public.treatment_plans;
DROP POLICY IF EXISTS "treatment_plans_insert_own" ON public.treatment_plans;
DROP POLICY IF EXISTS "treatment_plans_update_own" ON public.treatment_plans;
DROP POLICY IF EXISTS "treatment_plans_select"     ON public.treatment_plans;
DROP POLICY IF EXISTS "treatment_plans_insert"     ON public.treatment_plans;
DROP POLICY IF EXISTS "treatment_plans_update"     ON public.treatment_plans;

CREATE POLICY "treatment_plans_select" ON public.treatment_plans
  FOR SELECT USING (public.can_read_pool(pool_id));

CREATE POLICY "treatment_plans_insert" ON public.treatment_plans
  FOR INSERT WITH CHECK (
    auth.uid() = user_id
    AND status = 'active'
    AND public.can_write_pool(pool_id)
    AND (
      measurement_id IS NULL
      OR EXISTS (SELECT 1 FROM public.measurements m WHERE m.id = measurement_id AND m.pool_id = treatment_plans.pool_id)
    )
  );

CREATE POLICY "treatment_plans_update" ON public.treatment_plans
  FOR UPDATE USING (public.can_write_pool(pool_id))
  WITH CHECK (public.can_write_pool(pool_id));

DROP POLICY IF EXISTS "treatment_steps_select_own" ON public.treatment_steps;
DROP POLICY IF EXISTS "treatment_steps_insert_own" ON public.treatment_steps;
DROP POLICY IF EXISTS "treatment_steps_update_own" ON public.treatment_steps;
DROP POLICY IF EXISTS "treatment_steps_select"     ON public.treatment_steps;
DROP POLICY IF EXISTS "treatment_steps_insert"     ON public.treatment_steps;
DROP POLICY IF EXISTS "treatment_steps_update"     ON public.treatment_steps;

CREATE POLICY "treatment_steps_select" ON public.treatment_steps
  FOR SELECT USING (EXISTS (
    SELECT 1 FROM public.treatment_plans tp
    WHERE tp.id = plan_id AND public.can_read_pool(tp.pool_id)
  ));

-- Steps are inserted by whoever creates the plan, with their own products
CREATE POLICY "treatment_steps_insert" ON public.treatment_steps
  FOR INSERT WITH CHECK (
    status = 'pending'
    AND EXISTS (
      SELECT 1 FROM public.treatment_plans tp
      WHERE tp.id = plan_id AND tp.user_id = auth.uid() AND tp.status = 'active'
        AND public.can_write_pool(tp.pool_id)
    )
    AND (
      product_id IS NULL
      OR EXISTS (SELECT 1 FROM public.products pr WHERE pr.id = product_id AND pr.user_id = auth.uid())
    )
  );

-- Any writer can finish a step; a linked application must be the caller's own
CREATE POLICY "treatment_steps_update" ON public.treatment_steps
  FOR UPDATE USING (EXISTS (
    SELECT 1 FROM public.treatment_plans tp
    WHERE tp.id = plan_id AND tp.status = 'active' AND public.can_write_pool(tp.pool_id)
  ))
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.treatment_plans tp
      WHERE tp.id = plan_id AND tp.status = 'active' AND public.can_write_pool(tp.pool_id)
    )
    AND (
      application_id IS NULL
      OR EXISTS (SELECT 1 FROM public.product_applications pa WHERE pa.id = application_id AND pa.user_id = auth.uid())
    )
  );

-- Equipment
DROP POLICY IF EXISTS "pool_equipment_select_own" ON public.pool_equipment;
DROP POLICY IF EXISTS "pool_equipment_insert_own" ON public.pool_equipment;
DROP POLICY IF EXISTS "pool_equipment_update_own" ON public.pool_equipment;
DROP POLICY IF EXISTS "pool_equipment_delete_own" ON public.pool_equipment;
DROP POLICY IF EXISTS "pool_equipment_select"     ON public.pool_equipment;
DROP POLICY IF EXISTS "pool_equipment_insert"     ON public.pool_equipment;
DROP POLICY IF EXISTS "pool_equipment_update"     ON public.pool_equipment;
DROP POLICY IF EXISTS "pool_equipment_delete"     ON public.pool_equipment;

CREATE POLICY "pool_equipment_select" ON public.pool_equipment
  FOR SELECT USING (public.can_read_pool(pool_id));
CREATE POLICY "pool_equipment_insert" ON public.pool_equipment
  FOR INSERT WITH CHECK (auth.uid() = user_id AND public.can_write_pool(pool_id));
CREATE POLICY "pool_equipment_update" ON public.pool_equipment
  FOR UPDATE USING (public.can_write_pool(pool_id)) WITH CHECK (public.can_write_pool(pool_id));
CREATE POLICY "pool_equipment_delete" ON public.pool_equipment
  FOR DELETE USING (public.can_write_pool(pool_id));

-- Equipment logs: read by members, written by writers; an entry is deleted by
-- its author or by a pool manager
DROP POLICY IF EXISTS "filter_pressure_logs_select_own" ON public.filter_pressure_logs;
DROP POLICY IF EXISTS "filter_pressure_logs_insert_own" ON public.filter_pressure_logs;
DROP POLICY IF EXISTS "filter_pressure_logs_delete_own" ON public.filter_pressure_logs;
DROP POLICY IF EXISTS "filter_pressure_logs_select"     ON public.filter_pressure_logs;
DROP POLICY IF EXISTS "filter_pressure_logs_insert"     ON public.filter_pressure_logs;
DROP POLICY IF EXISTS "filter_pressure_logs_delete"     ON public.filter_pressure_logs;

CREATE POLICY "filter_pressure_logs_select" ON public.filter_pressure_logs
  FOR SELECT USING (EXISTS (
    SELECT 1 FROM public.pool_equipment e WHERE e.id = equipment_id AND public.can_read_pool(e.pool_id)
  ));
CREATE POLICY "filter_pressure_logs_insert" ON public.filter_pressure_logs
  FOR INSERT WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.pool_equipment e
      WHERE e.id = equipment_id AND e.kind = 'filter' AND public.can_write_pool(e.pool_id)
    )
  );
CREATE POLICY "filter_pressure_logs_delete" ON public.filter_pressure_logs
  FOR DELETE USING (
    EXISTS (SELECT 1 FROM public.pool_equipment e WHERE e.id = equipment_id
            AND (public.can_manage_pool(e.pool_id) OR (auth.uid() = user_id AND public.can_write_pool(e.pool_id))))
  );

DROP POLICY IF EXISTS "equipment_maintenance_logs_select_own" ON public.equipment_maintenance_logs;
DROP POLICY IF EXISTS "equipment_maintenance_logs_insert_own" ON public.equipment_maintenance_logs;
DROP POLICY IF EXISTS "equipment_maintenance_logs_delete_own" ON public.equipment_maintenance_logs;
DROP POLICY IF EXISTS "equipment_maintenance_logs_select"     ON public.equipment_maintenance_logs;
DROP POLICY IF EXISTS "equipment_maintenance_logs_insert"     ON public.equipment_maintenance_logs;
DROP POLICY IF EXISTS "equipment_maintenance_logs_delete"     ON public.equipment_maintenance_logs;

CREATE POLICY "equipment_maintenance_logs_select" ON public.equipment_maintenance_logs
  FOR SELECT USING (EXISTS (
    SELECT 1 FROM public.pool_equipment e WHERE e.id = equipment_id AND public.can_read_pool(e.pool_id)
  ));
CREATE POLICY "equipment_maintenance_logs_insert" ON public.equipment_maintenance_logs
  FOR INSERT WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.pool_equipment e
      WHERE e.id = equipment_id AND public.can_write_pool(e.pool_id)
    )
  );
CREATE POLICY "equipment_maintenance_logs_delete" ON public.equipment_maintenance_logs
  FOR DELETE USING (
    EXISTS (SELECT 1 FROM public.pool_equipment e WHERE e.id = equipment_id
            AND (public.can_manage_pool(e.pool_id) OR (auth.uid() = user_id AND public.can_write_pool(e.pool_id))))
  );

DROP POLICY IF EXISTS "pump_runtime_logs_select_own" ON public.pump_runtime_logs;
DROP POLICY IF EXISTS "pump_runtime_logs_insert_own" ON public.pump_runtime_logs;
DROP POLICY IF EXISTS "pump_runtime_logs_delete_own" ON public.pump_runtime_logs;
DROP POLICY IF EXISTS "pump_runtime_logs_select"     ON public.pump_runtime_logs;
DROP POLICY IF EXISTS "pump_runtime_logs_insert"     ON public.pump_runtime_logs;
DROP POLICY IF EXISTS "pump_runtime_logs_delete"     ON public.pump_runtime_logs;

CREATE POLICY "pump_runtime_logs_select" ON public.pump_runtime_logs
  FOR SELECT USING (EXISTS (
    SELECT 1 FROM public.pool_equipment e WHERE e.id = equipment_id AND public.can_read_pool(e.pool_id)
  ));
CREATE POLICY "pump_runtime_logs_insert" ON public.pump_runtime_logs
  FOR INSERT WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.pool_equipment e
      WHERE e.id = equipment_id AND e.kind = 'pump' AND public.can_write_pool(e.pool_id)
    )
  );
CREATE POLICY "pump_runtime_logs_delete" ON public.pump_runtime_logs
  FOR DELETE USING (
    EXISTS (SELECT 1 FROM public.pool_equipment e WHERE e.id = equipment_id
            AND (public.can_manage_pool(e.pool_id) OR (auth.uid() = user_id AND public.can_write_pool(e.pool_id))))
  );

-- Shares: a member sees their own share; managers see and manage all of the pool.
-- No INSERT policy: shares are created only by accept_pool_invitation.
DROP POLICY IF EXISTS "pool_shares_select" ON public.pool_shares;
DROP POLICY IF EXISTS "pool_shares_update" ON public.pool_shares;
DROP POLICY IF EXISTS "pool_shares_delete" ON public.pool_shares;

CREATE POLICY "pool_shares_select" ON public.pool_shares
  FOR SELECT USING (user_id = auth.uid() OR public.can_manage_pool(pool_id));
CREATE POLICY "pool_shares_update" ON public.pool_shares
  FOR UPDATE USING (public.can_manage_pool(pool_id)) WITH CHECK (public.can_manage_pool(pool_id));
-- Managers remove anyone; a member can leave
CREATE POLICY "pool_shares_delete" ON public.pool_shares
  FOR DELETE USING (user_id = auth.uid() OR public.can_manage_pool(pool_id));

REVOKE INSERT, UPDATE ON public.pool_shares FROM authenticated, anon;
GRANT UPDATE (permission) ON public.pool_shares TO authenticated;

-- Invitations: managers list and revoke; created/accepted only through functions
DROP POLICY IF EXISTS "pool_invitations_select" ON public.pool_invitations;
DROP POLICY IF EXISTS "pool_invitations_update" ON public.pool_invitations;

CREATE POLICY "pool_invitations_select" ON public.pool_invitations
  FOR SELECT USING (public.can_manage_pool(pool_id));
CREATE POLICY "pool_invitations_update" ON public.pool_invitations
  FOR UPDATE USING (public.can_manage_pool(pool_id)) WITH CHECK (public.can_manage_pool(pool_id));

REVOKE INSERT, UPDATE, DELETE ON public.pool_invitations FROM authenticated, anon;
GRANT UPDATE (revoked_at) ON public.pool_invitations TO authenticated;

-- Photos: the owner of the folder, or a member of the pool whose measurement
-- references the file — as long as the file's owner also has access to that
-- pool (a writer can't point a measurement at someone else's photo to read it).
CREATE OR REPLACE FUNCTION public.can_read_photo(p_name text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM measurements m
    WHERE m.image_url = p_name
      AND public.can_read_pool(m.pool_id)
      AND public.pool_access_of(m.pool_id, nullif(split_part(p_name, '/', 1), '')::uuid) IS NOT NULL
  );
$$;

REVOKE ALL ON FUNCTION public.can_read_photo(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_read_photo(text) TO authenticated;

DROP POLICY IF EXISTS "measurement_photos_select_own" ON storage.objects;
CREATE POLICY "measurement_photos_select_own" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'measurement-photos'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.can_read_photo(name)
    )
  );

-- apply_product_usage: the measurement must be in a pool the caller can write.
-- The product stays the caller's own (stock is personal).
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

  IF p_idempotency_key IS NOT NULL THEN
    SELECT id INTO v_app_id
    FROM product_applications
    WHERE user_id = v_user_id AND idempotency_key = p_idempotency_key;

    IF FOUND THEN
      RETURN v_app_id;
    END IF;
  END IF;

  IF p_measurement_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM measurements m
    WHERE m.id = p_measurement_id AND public.can_write_pool(m.pool_id)
  ) THEN
    RAISE EXCEPTION 'Medição não encontrada ou sem permissão';
  END IF;

  SELECT * INTO v_product
  FROM products
  WHERE id = p_product_id AND user_id = v_user_id AND deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Produto não encontrado ou sem permissão';
  END IF;

  IF p_unit IS DISTINCT FROM v_product.unit THEN
    RAISE EXCEPTION 'Unidade % diferente da unidade do produto (%)', p_unit, v_product.unit;
  END IF;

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

-- 7. CYA estimate across members ------------------------------------------------
-- Applications attributed to the pool (through their measurement) after p_since,
-- from every member, with only the fields the estimate uses. Soft-deleted
-- measurements/products still count: the chemicals went into the water.
CREATE OR REPLACE FUNCTION public.pool_cya_applications(p_pool_id uuid, p_since timestamptz)
RETURNS TABLE (quantity_used numeric, unit text, applied_at timestamptz, catalog_key text, concentration numeric)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT pa.quantity_used, pa.unit, pa.applied_at, pr.catalog_key, pr.concentration
  FROM product_applications pa
  JOIN measurements m ON m.id = pa.measurement_id
  LEFT JOIN products pr ON pr.id = pa.product_id
  WHERE public.can_read_pool(p_pool_id)
    AND m.pool_id = p_pool_id
    AND pa.applied_at > p_since
    AND pa.product_id IS NOT NULL
  ORDER BY pa.applied_at;
$$;

REVOKE ALL ON FUNCTION public.pool_cya_applications(uuid, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pool_cya_applications(uuid, timestamptz) TO authenticated;

-- 4. Invitation functions -------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_pool_invitation(p_pool_id uuid, p_permission text)
RETURNS TABLE (id uuid, token text, expires_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_token   text;
  v_id      uuid;
  v_expires timestamptz := now() + interval '7 days';
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Não autenticado';
  END IF;
  IF p_permission IS NULL OR p_permission NOT IN ('read', 'write') THEN
    RAISE EXCEPTION 'Permissão inválida';
  END IF;
  IF NOT public.can_manage_pool(p_pool_id) THEN
    RAISE EXCEPTION 'Só quem administra a piscina pode convidar';
  END IF;
  IF (SELECT count(*) FROM pool_invitations i
      WHERE i.pool_id = p_pool_id AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > now()) >= 10 THEN
    RAISE EXCEPTION 'Limite de 10 convites pendentes por piscina. Revogue algum antes de criar outro.';
  END IF;

  -- 244 random bits from two v4 UUIDs (built-in, no extension schema needed)
  v_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');

  INSERT INTO pool_invitations (pool_id, token_hash, permission, created_by, expires_at)
  VALUES (p_pool_id, sha256(convert_to(v_token, 'UTF8')), p_permission, auth.uid(), v_expires)
  RETURNING pool_invitations.id INTO v_id;

  RETURN QUERY SELECT v_id, v_token, v_expires;
END;
$$;

-- What the invitee sees before accepting. status: valid | expired | used | revoked | member
CREATE OR REPLACE FUNCTION public.get_pool_invitation(p_token text)
RETURNS TABLE (pool_id uuid, pool_name text, permission text, inviter_email text, expires_at timestamptz, status text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT i.pool_id, p.name, i.permission, u.email::text, i.expires_at,
         CASE
           WHEN i.revoked_at IS NOT NULL THEN 'revoked'
           WHEN i.accepted_at IS NOT NULL THEN 'used'
           WHEN i.expires_at <= now() THEN 'expired'
           WHEN public.pool_access_of(i.pool_id, auth.uid()) IS NOT NULL THEN 'member'
           ELSE 'valid'
         END
  FROM pool_invitations i
  JOIN pools p ON p.id = i.pool_id
  LEFT JOIN auth.users u ON u.id = i.created_by
  WHERE auth.uid() IS NOT NULL
    AND p_token IS NOT NULL
    AND i.token_hash = sha256(convert_to(p_token, 'UTF8'));
$$;

-- Single use: the row is locked, checked and marked in one transaction
CREATE OR REPLACE FUNCTION public.accept_pool_invitation(p_token text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_inv pool_invitations%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Não autenticado';
  END IF;

  SELECT * INTO v_inv FROM pool_invitations
  WHERE p_token IS NOT NULL AND token_hash = sha256(convert_to(p_token, 'UTF8'))
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Convite não encontrado';
  END IF;
  IF v_inv.revoked_at IS NOT NULL THEN
    RAISE EXCEPTION 'Este convite foi cancelado';
  END IF;
  IF v_inv.accepted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Este convite já foi usado';
  END IF;
  IF v_inv.expires_at <= now() THEN
    RAISE EXCEPTION 'Este convite expirou. Peça um novo link.';
  END IF;
  IF public.pool_access_of(v_inv.pool_id, v_uid) IS NOT NULL THEN
    RAISE EXCEPTION 'Você já tem acesso a esta piscina';
  END IF;

  INSERT INTO pool_shares (pool_id, user_id, permission, granted_by)
  VALUES (v_inv.pool_id, v_uid, v_inv.permission, v_inv.created_by);

  UPDATE pool_invitations SET accepted_by = v_uid, accepted_at = now() WHERE id = v_inv.id;

  RETURN v_inv.pool_id;
END;
$$;

-- Members of a pool, with e-mail. Managers see everyone; other members see
-- the managers and themselves.
CREATE OR REPLACE FUNCTION public.pool_members(p_pool_id uuid)
RETURNS TABLE (user_id uuid, email text, access text, via text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH members AS (
    SELECT m.user_id, public.pool_access_of(p_pool_id, m.user_id) AS access, 'organization'::text AS via
    FROM pools p JOIN memberships m ON m.organization_id = p.organization_id
    WHERE p.id = p_pool_id
    UNION
    SELECT s.user_id, public.pool_access_of(p_pool_id, s.user_id), 'share'
    FROM pool_shares s
    WHERE s.pool_id = p_pool_id
      AND NOT EXISTS (
        SELECT 1 FROM pools p JOIN memberships m ON m.organization_id = p.organization_id
        WHERE p.id = p_pool_id AND m.user_id = s.user_id
      )
  )
  SELECT mb.user_id, u.email::text, mb.access, mb.via
  FROM members mb
  LEFT JOIN auth.users u ON u.id = mb.user_id
  WHERE public.can_read_pool(p_pool_id)
    AND (public.can_manage_pool(p_pool_id) OR mb.access = 'manage' OR mb.user_id = auth.uid())
  ORDER BY (mb.access = 'manage') DESC, u.email;
$$;

REVOKE ALL ON FUNCTION public.create_pool_invitation(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_pool_invitation(text)          FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.accept_pool_invitation(text)       FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.pool_members(uuid)                 FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_pool_invitation(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_pool_invitation(text)          TO authenticated;
GRANT EXECUTE ON FUNCTION public.accept_pool_invitation(text)       TO authenticated;
GRANT EXECUTE ON FUNCTION public.pool_members(uuid)                 TO authenticated;

NOTIFY pgrst, 'reload schema';
