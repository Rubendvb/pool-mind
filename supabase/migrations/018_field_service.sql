-- ============================================================
-- 018 — B2B field service (Fase 13)
--
-- 1. Business organizations: created by create_business_organization() (INSERT
--    on organizations stays revoked). Owners/admins rename them.
-- 2. Team: org_invitations (same single-use hashed-token pattern as
--    pool_invitations) for the roles 'admin' and 'technician' ONLY. The org
--    role 'client' gives read on EVERY pool of the organization
--    (pool_access_of, 017), so a customer must never get it: customers get a
--    'read' pool_share through the Fase 12 pool invitation instead.
--    org_members / set_org_member_role / remove_org_member manage the team.
-- 3. CRM: clients → properties (business organizations only). pools.property_id
--    links a pool to a property of the SAME organization (trigger).
-- 4. service_visits: one visit to one pool. organization_id is copied from the
--    pool (trigger), so a visit always belongs to the pool's organization and
--    only that organization's staff (owner/admin/technician) creates it — a
--    write-sharer from another organization can't. Technician must be staff of
--    the organization; before/after measurements must be of the visit's pool.
--    Technicians update only visits assigned to them (or unassigned).
--    visit_applications() lists the products applied during the visit.
-- 5. Private bucket visit-reports (<organization_id>/<visit_id>.pdf), staff only.
--    Customers receive a signed URL created by the server.
-- Inventory lots, budgets and audit_log are Fase 14 (migration 019).
-- Additive and re-runnable.
-- ============================================================

-- 1. Business organizations -----------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_business_organization(p_name text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid  uuid := auth.uid();
  v_name text := btrim(coalesce(p_name, ''));
  v_org  uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Não autenticado';
  END IF;
  IF char_length(v_name) NOT BETWEEN 1 AND 120 THEN
    RAISE EXCEPTION 'Nome da empresa deve ter entre 1 e 120 caracteres';
  END IF;
  IF (SELECT count(*) FROM organizations WHERE created_by = v_uid AND kind = 'business') >= 3 THEN
    RAISE EXCEPTION 'Limite de 3 empresas por usuário';
  END IF;
  INSERT INTO organizations (name, kind, created_by) VALUES (v_name, 'business', v_uid)
  RETURNING id INTO v_org;
  INSERT INTO memberships (organization_id, user_id, role) VALUES (v_org, v_uid, 'owner');
  RETURN v_org;
END;
$$;

REVOKE ALL ON FUNCTION public.create_business_organization(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_business_organization(text) TO authenticated;

-- Staff = members who work for the organization (never 'client')
CREATE OR REPLACE FUNCTION public.is_org_staff(p_org_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT public.has_org_role(p_org_id, ARRAY['owner', 'admin', 'technician']);
$$;

CREATE OR REPLACE FUNCTION public.is_org_admin(p_org_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT public.has_org_role(p_org_id, ARRAY['owner', 'admin']);
$$;

CREATE OR REPLACE FUNCTION public.is_business_org(p_org_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM organizations WHERE id = p_org_id AND kind = 'business');
$$;

REVOKE ALL ON FUNCTION public.is_org_staff(uuid)    FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_org_admin(uuid)    FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_business_org(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_org_staff(uuid)    TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_org_admin(uuid)    TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_business_org(uuid) TO authenticated;

-- Renaming: owners/admins of a business organization
DROP POLICY IF EXISTS "organizations_update_admin" ON public.organizations;
CREATE POLICY "organizations_update_admin" ON public.organizations
  FOR UPDATE USING (kind = 'business' AND public.is_org_admin(id))
  WITH CHECK (kind = 'business' AND public.is_org_admin(id));
GRANT UPDATE (name) ON public.organizations TO authenticated;

-- 2. Team ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.org_invitations (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid        NOT NULL REFERENCES public.organizations ON DELETE CASCADE,
  token_hash      bytea       NOT NULL UNIQUE,
  role            text        NOT NULL CHECK (role IN ('admin', 'technician')),
  created_by      uuid        REFERENCES auth.users ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  expires_at      timestamptz NOT NULL,
  accepted_by     uuid        REFERENCES auth.users ON DELETE SET NULL,
  accepted_at     timestamptz,
  revoked_at      timestamptz,
  CHECK ((accepted_by IS NULL) = (accepted_at IS NULL))
);

CREATE INDEX IF NOT EXISTS org_invitations_org_idx ON public.org_invitations (organization_id, created_at DESC);

ALTER TABLE public.org_invitations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "org_invitations_select" ON public.org_invitations;
DROP POLICY IF EXISTS "org_invitations_update" ON public.org_invitations;
CREATE POLICY "org_invitations_select" ON public.org_invitations
  FOR SELECT USING (public.is_org_admin(organization_id));
CREATE POLICY "org_invitations_update" ON public.org_invitations
  FOR UPDATE USING (public.is_org_admin(organization_id)) WITH CHECK (public.is_org_admin(organization_id));
REVOKE INSERT, UPDATE, DELETE ON public.org_invitations FROM authenticated, anon;
GRANT UPDATE (revoked_at) ON public.org_invitations TO authenticated;

-- Only the owner invites admins; owners and admins invite technicians
CREATE OR REPLACE FUNCTION public.create_org_invitation(p_org_id uuid, p_role text)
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
  IF p_role IS NULL OR p_role NOT IN ('admin', 'technician') THEN
    RAISE EXCEPTION 'Papel inválido: convide como administrador(a) ou técnico(a)';
  END IF;
  IF NOT public.is_business_org(p_org_id) THEN
    RAISE EXCEPTION 'Equipe só existe em empresas';
  END IF;
  IF p_role = 'admin' AND NOT public.has_org_role(p_org_id, ARRAY['owner']) THEN
    RAISE EXCEPTION 'Só o(a) dono(a) da empresa convida administradores';
  END IF;
  IF NOT public.is_org_admin(p_org_id) THEN
    RAISE EXCEPTION 'Só quem administra a empresa pode convidar';
  END IF;
  IF (SELECT count(*) FROM org_invitations i
      WHERE i.organization_id = p_org_id AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > now()) >= 20 THEN
    RAISE EXCEPTION 'Limite de 20 convites pendentes. Revogue algum antes de criar outro.';
  END IF;

  v_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  INSERT INTO org_invitations (organization_id, token_hash, role, created_by, expires_at)
  VALUES (p_org_id, sha256(convert_to(v_token, 'UTF8')), p_role, auth.uid(), v_expires)
  RETURNING org_invitations.id INTO v_id;

  RETURN QUERY SELECT v_id, v_token, v_expires;
END;
$$;

-- status: valid | expired | used | revoked | member
CREATE OR REPLACE FUNCTION public.get_org_invitation(p_token text)
RETURNS TABLE (organization_id uuid, organization_name text, role text, inviter_email text, expires_at timestamptz, status text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT i.organization_id, o.name, i.role, u.email::text, i.expires_at,
         CASE
           WHEN i.revoked_at IS NOT NULL THEN 'revoked'
           WHEN i.accepted_at IS NOT NULL THEN 'used'
           WHEN i.expires_at <= now() THEN 'expired'
           WHEN EXISTS (SELECT 1 FROM memberships m WHERE m.organization_id = i.organization_id AND m.user_id = auth.uid()) THEN 'member'
           ELSE 'valid'
         END
  FROM org_invitations i
  JOIN organizations o ON o.id = i.organization_id
  LEFT JOIN auth.users u ON u.id = i.created_by
  WHERE auth.uid() IS NOT NULL
    AND p_token IS NOT NULL
    AND i.token_hash = sha256(convert_to(p_token, 'UTF8'));
$$;

CREATE OR REPLACE FUNCTION public.accept_org_invitation(p_token text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_inv org_invitations%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Não autenticado';
  END IF;
  SELECT * INTO v_inv FROM org_invitations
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
  IF EXISTS (SELECT 1 FROM memberships WHERE organization_id = v_inv.organization_id AND user_id = v_uid) THEN
    RAISE EXCEPTION 'Você já faz parte desta empresa';
  END IF;

  INSERT INTO memberships (organization_id, user_id, role) VALUES (v_inv.organization_id, v_uid, v_inv.role);
  UPDATE org_invitations SET accepted_by = v_uid, accepted_at = now() WHERE id = v_inv.id;
  RETURN v_inv.organization_id;
END;
$$;

-- Team list, with e-mail, for the organization's staff
CREATE OR REPLACE FUNCTION public.org_members(p_org_id uuid)
RETURNS TABLE (user_id uuid, email text, role text, created_at timestamptz)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT m.user_id, u.email::text, m.role, m.created_at
  FROM memberships m
  LEFT JOIN auth.users u ON u.id = m.user_id
  WHERE m.organization_id = p_org_id
    AND public.is_org_staff(p_org_id)
  ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 WHEN 'technician' THEN 2 ELSE 3 END, u.email;
$$;

-- Only the owner changes roles (admin ↔ technician). The owner's role never changes here.
CREATE OR REPLACE FUNCTION public.set_org_member_role(p_org_id uuid, p_user_id uuid, p_role text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_current text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Não autenticado';
  END IF;
  IF p_role IS NULL OR p_role NOT IN ('admin', 'technician') THEN
    RAISE EXCEPTION 'Papel inválido';
  END IF;
  IF NOT public.is_business_org(p_org_id) OR NOT public.has_org_role(p_org_id, ARRAY['owner']) THEN
    RAISE EXCEPTION 'Só o(a) dono(a) da empresa altera papéis';
  END IF;
  SELECT role INTO v_current FROM memberships WHERE organization_id = p_org_id AND user_id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pessoa não encontrada na equipe';
  END IF;
  IF v_current = 'owner' THEN
    RAISE EXCEPTION 'O papel do(a) dono(a) não pode ser alterado';
  END IF;
  UPDATE memberships SET role = p_role WHERE organization_id = p_org_id AND user_id = p_user_id;
END;
$$;

-- Owner removes anyone but themselves; admin removes technicians; anyone but the owner can leave
CREATE OR REPLACE FUNCTION public.remove_org_member(p_org_id uuid, p_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid    uuid := auth.uid();
  v_target text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Não autenticado';
  END IF;
  IF NOT public.is_business_org(p_org_id) THEN
    RAISE EXCEPTION 'Equipe só existe em empresas';
  END IF;
  SELECT role INTO v_target FROM memberships WHERE organization_id = p_org_id AND user_id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pessoa não encontrada na equipe';
  END IF;
  IF v_target = 'owner' THEN
    RAISE EXCEPTION 'O(a) dono(a) não pode sair nem ser removido(a) da empresa';
  END IF;
  IF p_user_id <> v_uid
     AND NOT public.has_org_role(p_org_id, ARRAY['owner'])
     AND NOT (v_target = 'technician' AND public.has_org_role(p_org_id, ARRAY['admin'])) THEN
    RAISE EXCEPTION 'Sem permissão para remover esta pessoa';
  END IF;
  DELETE FROM memberships WHERE organization_id = p_org_id AND user_id = p_user_id;
  -- Visits assigned to the person go back to "sem técnico"
  UPDATE service_visits SET technician_id = NULL
   WHERE organization_id = p_org_id AND technician_id = p_user_id AND status IN ('scheduled', 'in_progress');
END;
$$;

-- 3. CRM ------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.clients (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid        NOT NULL REFERENCES public.organizations ON DELETE CASCADE,
  name            text        NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  phone           text        CHECK (char_length(phone) <= 40),
  email           text        CHECK (char_length(email) <= 200),
  document        text        CHECK (char_length(document) <= 40),
  notes           text        CHECK (char_length(notes) <= 2000),
  created_by      uuid        REFERENCES auth.users ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  archived_at     timestamptz
);

CREATE INDEX IF NOT EXISTS clients_org_name_idx ON public.clients (organization_id, name);

CREATE TABLE IF NOT EXISTS public.properties (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid        NOT NULL REFERENCES public.organizations ON DELETE CASCADE,
  client_id       uuid        NOT NULL REFERENCES public.clients ON DELETE CASCADE,
  label           text        NOT NULL CHECK (char_length(label) BETWEEN 1 AND 120),
  address         text        CHECK (char_length(address) <= 300),
  notes           text        CHECK (char_length(notes) <= 2000),
  created_by      uuid        REFERENCES auth.users ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS properties_client_idx ON public.properties (client_id, created_at);
CREATE INDEX IF NOT EXISTS properties_org_idx    ON public.properties (organization_id);

ALTER TABLE public.clients    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.properties ENABLE ROW LEVEL SECURITY;

-- Clients only in business organizations
CREATE OR REPLACE FUNCTION public.clients_check_org()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT public.is_business_org(NEW.organization_id) THEN
    RAISE EXCEPTION 'Clientes só podem ser cadastrados em uma empresa';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.clients_check_org() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_clients_check_org ON public.clients;
CREATE TRIGGER trg_clients_check_org
  BEFORE INSERT ON public.clients
  FOR EACH ROW EXECUTE FUNCTION public.clients_check_org();

-- A property belongs to its client's organization (never the one sent by the app)
CREATE OR REPLACE FUNCTION public.properties_set_org()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_org uuid;
BEGIN
  SELECT organization_id INTO v_org FROM clients WHERE id = NEW.client_id;
  IF v_org IS NULL THEN
    RAISE EXCEPTION 'Cliente não encontrado';
  END IF;
  NEW.organization_id := v_org;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.properties_set_org() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_properties_set_org ON public.properties;
CREATE TRIGGER trg_properties_set_org
  BEFORE INSERT ON public.properties
  FOR EACH ROW EXECUTE FUNCTION public.properties_set_org();

-- Staff reads the CRM; owners/admins write it
DROP POLICY IF EXISTS "clients_select" ON public.clients;
DROP POLICY IF EXISTS "clients_insert" ON public.clients;
DROP POLICY IF EXISTS "clients_update" ON public.clients;
DROP POLICY IF EXISTS "clients_delete" ON public.clients;
CREATE POLICY "clients_select" ON public.clients FOR SELECT USING (public.is_org_staff(organization_id));
CREATE POLICY "clients_insert" ON public.clients FOR INSERT
  WITH CHECK (auth.uid() = created_by AND public.is_org_admin(organization_id));
CREATE POLICY "clients_update" ON public.clients FOR UPDATE
  USING (public.is_org_admin(organization_id)) WITH CHECK (public.is_org_admin(organization_id));
CREATE POLICY "clients_delete" ON public.clients FOR DELETE USING (public.is_org_admin(organization_id));

REVOKE UPDATE ON public.clients FROM authenticated, anon;
GRANT UPDATE (name, phone, email, document, notes, archived_at) ON public.clients TO authenticated;

DROP POLICY IF EXISTS "properties_select" ON public.properties;
DROP POLICY IF EXISTS "properties_insert" ON public.properties;
DROP POLICY IF EXISTS "properties_update" ON public.properties;
DROP POLICY IF EXISTS "properties_delete" ON public.properties;
CREATE POLICY "properties_select" ON public.properties FOR SELECT USING (public.is_org_staff(organization_id));
CREATE POLICY "properties_insert" ON public.properties FOR INSERT
  WITH CHECK (auth.uid() = created_by AND public.is_org_admin(organization_id));
CREATE POLICY "properties_update" ON public.properties FOR UPDATE
  USING (public.is_org_admin(organization_id)) WITH CHECK (public.is_org_admin(organization_id));
CREATE POLICY "properties_delete" ON public.properties FOR DELETE USING (public.is_org_admin(organization_id));

REVOKE UPDATE ON public.properties FROM authenticated, anon;
GRANT UPDATE (label, address, notes) ON public.properties TO authenticated;

-- pools.property_id: a property of the pool's own organization
ALTER TABLE public.pools
  ADD COLUMN IF NOT EXISTS property_id uuid REFERENCES public.properties ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS pools_property_idx ON public.pools (property_id) WHERE property_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.pools_validate_property()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.property_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM properties WHERE id = NEW.property_id AND organization_id = NEW.organization_id
  ) THEN
    RAISE EXCEPTION 'O imóvel precisa ser da mesma empresa da piscina';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.pools_validate_property() FROM PUBLIC, anon, authenticated;

-- Runs after trg_pools_set_organization (triggers fire in name order)
DROP TRIGGER IF EXISTS trg_pools_validate_property ON public.pools;
CREATE TRIGGER trg_pools_validate_property
  BEFORE INSERT OR UPDATE OF property_id ON public.pools
  FOR EACH ROW EXECUTE FUNCTION public.pools_validate_property();

GRANT UPDATE (property_id) ON public.pools TO authenticated;

-- 4. Service visits -----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.service_visits (
  id                    uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id       uuid        NOT NULL REFERENCES public.organizations ON DELETE CASCADE,
  pool_id               uuid        NOT NULL REFERENCES public.pools ON DELETE CASCADE,
  technician_id         uuid        REFERENCES auth.users ON DELETE SET NULL,
  scheduled_for         timestamptz NOT NULL,
  status                text        NOT NULL DEFAULT 'scheduled'
                                    CHECK (status IN ('scheduled', 'in_progress', 'done', 'cancelled')),
  check_in_at           timestamptz,
  check_out_at          timestamptz,
  before_measurement_id uuid        REFERENCES public.measurements ON DELETE SET NULL,
  after_measurement_id  uuid        REFERENCES public.measurements ON DELETE SET NULL,
  checklist             text[]      NOT NULL DEFAULT '{}' CHECK (cardinality(checklist) <= 30),
  notes                 text        CHECK (char_length(notes) <= 4000),
  report_path           text,
  report_generated_at   timestamptz,
  created_by            uuid        REFERENCES auth.users ON DELETE SET NULL,
  created_at            timestamptz NOT NULL DEFAULT now(),
  CHECK (check_out_at IS NULL OR (check_in_at IS NOT NULL AND check_out_at >= check_in_at)),
  CHECK (status <> 'in_progress' OR check_in_at IS NOT NULL),
  CHECK (status <> 'done' OR check_out_at IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS service_visits_org_idx  ON public.service_visits (organization_id, scheduled_for);
CREATE INDEX IF NOT EXISTS service_visits_tech_idx ON public.service_visits (technician_id, scheduled_for);
CREATE INDEX IF NOT EXISTS service_visits_pool_idx ON public.service_visits (pool_id, scheduled_for DESC);

ALTER TABLE public.service_visits ENABLE ROW LEVEL SECURITY;

-- organization_id comes from the pool; technician and measurements are checked
CREATE OR REPLACE FUNCTION public.service_visits_validate()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT organization_id INTO NEW.organization_id FROM pools WHERE id = NEW.pool_id;
    IF NEW.organization_id IS NULL THEN
      RAISE EXCEPTION 'Piscina não encontrada';
    END IF;
    IF NOT public.is_business_org(NEW.organization_id) THEN
      RAISE EXCEPTION 'Atendimentos só existem para piscinas de uma empresa';
    END IF;
  END IF;
  -- Checked only when set/changed: a past visit keeps the technician who left the team
  IF NEW.technician_id IS NOT NULL
     AND (TG_OP = 'INSERT' OR NEW.technician_id IS DISTINCT FROM OLD.technician_id)
     AND NOT EXISTS (
    SELECT 1 FROM memberships
    WHERE organization_id = NEW.organization_id AND user_id = NEW.technician_id
      AND role IN ('owner', 'admin', 'technician')
  ) THEN
    RAISE EXCEPTION 'O técnico precisa fazer parte da equipe da empresa';
  END IF;
  IF NEW.before_measurement_id IS NOT NULL
     AND (TG_OP = 'INSERT' OR NEW.before_measurement_id IS DISTINCT FROM OLD.before_measurement_id)
     AND NOT EXISTS (
    SELECT 1 FROM measurements WHERE id = NEW.before_measurement_id AND pool_id = NEW.pool_id
  ) THEN
    RAISE EXCEPTION 'A medição de chegada precisa ser desta piscina';
  END IF;
  IF NEW.after_measurement_id IS NOT NULL
     AND (TG_OP = 'INSERT' OR NEW.after_measurement_id IS DISTINCT FROM OLD.after_measurement_id)
     AND NOT EXISTS (
    SELECT 1 FROM measurements WHERE id = NEW.after_measurement_id AND pool_id = NEW.pool_id
  ) THEN
    RAISE EXCEPTION 'A medição de saída precisa ser desta piscina';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.service_visits_validate() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_service_visits_validate ON public.service_visits;
CREATE TRIGGER trg_service_visits_validate
  BEFORE INSERT OR UPDATE ON public.service_visits
  FOR EACH ROW EXECUTE FUNCTION public.service_visits_validate();

DROP POLICY IF EXISTS "service_visits_select" ON public.service_visits;
DROP POLICY IF EXISTS "service_visits_insert" ON public.service_visits;
DROP POLICY IF EXISTS "service_visits_update" ON public.service_visits;
DROP POLICY IF EXISTS "service_visits_delete" ON public.service_visits;

-- Staff, plus anyone who can read the pool (the customer sees the visit history)
CREATE POLICY "service_visits_select" ON public.service_visits
  FOR SELECT USING (public.is_org_staff(organization_id) OR public.can_read_pool(pool_id));

-- organization_id is already the pool's (BEFORE trigger) when this runs
CREATE POLICY "service_visits_insert" ON public.service_visits
  FOR INSERT WITH CHECK (auth.uid() = created_by AND public.is_org_staff(organization_id));

-- Admins update any visit; a technician only theirs or unassigned ones (and can't hand them to someone else)
CREATE POLICY "service_visits_update" ON public.service_visits
  FOR UPDATE USING (
    public.is_org_admin(organization_id)
    OR (public.is_org_staff(organization_id) AND (technician_id IS NULL OR technician_id = auth.uid()))
  )
  WITH CHECK (
    public.is_org_admin(organization_id)
    OR (public.is_org_staff(organization_id) AND (technician_id IS NULL OR technician_id = auth.uid()))
  );

CREATE POLICY "service_visits_delete" ON public.service_visits
  FOR DELETE USING (public.is_org_admin(organization_id));

REVOKE UPDATE ON public.service_visits FROM authenticated, anon;
GRANT UPDATE (technician_id, scheduled_for, status, check_in_at, check_out_at, before_measurement_id,
              after_measurement_id, checklist, notes, report_path, report_generated_at)
  ON public.service_visits TO authenticated;

-- Products applied to the visit's pool between check-in and check-out, by any
-- member (product_applications RLS is per user: an admin writing the report
-- would not see the technician's). Only what the report shows: no cost/notes.
CREATE OR REPLACE FUNCTION public.visit_applications(p_visit_id uuid)
RETURNS TABLE (product_name text, quantity_used numeric, unit text, applied_at timestamptz)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT pa.product_name, pa.quantity_used, pa.unit, pa.applied_at
  FROM service_visits v
  JOIN measurements m ON m.pool_id = v.pool_id
  JOIN product_applications pa ON pa.measurement_id = m.id
  WHERE v.id = p_visit_id
    AND v.check_in_at IS NOT NULL
    AND pa.applied_at >= v.check_in_at
    AND pa.applied_at <= coalesce(v.check_out_at, now())
    AND (public.is_org_staff(v.organization_id) OR public.can_read_pool(v.pool_id))
  ORDER BY pa.applied_at;
$$;

REVOKE ALL ON FUNCTION public.visit_applications(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.visit_applications(uuid) TO authenticated;

-- 5. Reports bucket ---------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('visit-reports', 'visit-reports', false, 5242880, ARRAY['application/pdf'])
ON CONFLICT (id) DO NOTHING;

-- First folder of the path = organization id; staff of that organization only
CREATE OR REPLACE FUNCTION public.is_org_staff_path(p_name text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT CASE
    WHEN split_part(p_name, '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      THEN public.is_org_staff(split_part(p_name, '/', 1)::uuid)
    ELSE false
  END;
$$;
REVOKE ALL ON FUNCTION public.is_org_staff_path(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_org_staff_path(text) TO authenticated;

DROP POLICY IF EXISTS "visit_reports_select" ON storage.objects;
DROP POLICY IF EXISTS "visit_reports_insert" ON storage.objects;
DROP POLICY IF EXISTS "visit_reports_update" ON storage.objects;
DROP POLICY IF EXISTS "visit_reports_delete" ON storage.objects;
CREATE POLICY "visit_reports_select" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'visit-reports' AND public.is_org_staff_path(name));
CREATE POLICY "visit_reports_insert" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'visit-reports' AND public.is_org_staff_path(name));
CREATE POLICY "visit_reports_update" ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'visit-reports' AND public.is_org_staff_path(name))
  WITH CHECK (bucket_id = 'visit-reports' AND public.is_org_staff_path(name));
CREATE POLICY "visit_reports_delete" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'visit-reports' AND public.is_org_staff_path(name));

-- Grants for the new functions --------------------------------------------------------
REVOKE ALL ON FUNCTION public.create_org_invitation(uuid, text)    FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_org_invitation(text)             FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.accept_org_invitation(text)          FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.org_members(uuid)                    FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_org_member_role(uuid, uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.remove_org_member(uuid, uuid)        FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_org_invitation(uuid, text)    TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_org_invitation(text)             TO authenticated;
GRANT EXECUTE ON FUNCTION public.accept_org_invitation(text)          TO authenticated;
GRANT EXECUTE ON FUNCTION public.org_members(uuid)                    TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_org_member_role(uuid, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.remove_org_member(uuid, uuid)        TO authenticated;

NOTIFY pgrst, 'reload schema';
