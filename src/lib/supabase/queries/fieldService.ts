import { cache } from "react";
import { cookies } from "next/headers";
import { createClient } from "../server";
import { getCurrentUser } from "../user";
import { isInviteToken } from "@/lib/sharing";
import type { OrgRole, TeamInviteRole, VisitStatus } from "@/lib/fieldService";

// Reads for the B2B area (Fase 13, migration 018). RLS limits every query to
// what the user may see; these never filter by user_id for authorization.

/** Cookie holding the company the user is working for in /pro */
export const ACTIVE_ORG_COOKIE = "active_org_id";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Company id saved in the cookie, not validated against the user's companies: getActiveOrg() checks it */
export const getActiveOrgHint = cache(async (): Promise<string | null> => {
  const value = (await cookies()).get(ACTIVE_ORG_COOKIE)?.value;
  return value && UUID.test(value) ? value : null;
});

export interface MyOrganization {
  id: string;
  name: string;
  kind: "personal" | "business";
  role: OrgRole;
}

/** Organizations the user belongs to, with their role (personal first) */
export const getMyOrganizations = cache(async (): Promise<MyOrganization[]> => {
  const user = await getCurrentUser();
  if (!user) return [];
  const supabase = await createClient();
  // One round trip, starting from the user's own rows (memberships_user_idx):
  // an unfiltered select on organizations would run its RLS on every company
  const { data, error } = await supabase
    .from("memberships")
    .select("role, organizations!inner(id, name, kind, created_at)")
    .eq("user_id", user.id);
  if (error) return [];
  return (data ?? [])
    .sort((a, b) => a.organizations.created_at.localeCompare(b.organizations.created_at))
    .map(({ role, organizations: o }) => ({ id: o.id, name: o.name, kind: o.kind, role }))
    .sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "personal" ? -1 : 1));
});

export const getPersonalOrgId = cache(async (): Promise<string | null> => {
  const orgs = await getMyOrganizations();
  return orgs.find((o) => o.kind === "personal")?.id ?? null;
});

/** Companies where the user works (owner/admin/technician) */
export const getBusinessOrgs = cache(async (): Promise<MyOrganization[]> => {
  const orgs = await getMyOrganizations();
  return orgs.filter((o) => o.kind === "business" && o.role !== "client");
});

/** The company in the cookie when the user still works there, otherwise the first one */
export const getActiveOrg = cache(async (): Promise<MyOrganization | null> => {
  const orgs = await getBusinessOrgs();
  if (orgs.length === 0) return null;
  const activeId = await getActiveOrgHint();
  return orgs.find((o) => o.id === activeId) ?? orgs[0];
});

export interface TeamMember {
  user_id: string;
  email: string | null;
  role: OrgRole;
  created_at: string;
}

export const getTeam = cache(async (orgId: string): Promise<TeamMember[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("org_members", { p_org_id: orgId });
  if (error) return [];
  return data ?? [];
});

export interface PendingTeamInvitation {
  id: string;
  role: TeamInviteRole;
  created_at: string;
  expires_at: string;
}

export const getPendingTeamInvitations = cache(async (orgId: string): Promise<PendingTeamInvitation[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("org_invitations")
    .select("id, role, created_at, expires_at")
    .eq("organization_id", orgId)
    .is("accepted_at", null)
    .is("revoked_at", null)
    .gt("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false });
  if (error) return [];
  return data ?? [];
});

export interface TeamInvitationPreview {
  organization_id: string;
  organization_name: string;
  role: TeamInviteRole;
  inviter_email: string | null;
  expires_at: string;
  status: "valid" | "expired" | "used" | "revoked" | "member";
}

export const getTeamInvitationPreview = cache(async (token: string): Promise<TeamInvitationPreview | null> => {
  if (!isInviteToken(token)) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_org_invitation", { p_token: token });
  if (error) return null;
  return data?.[0] ?? null;
});

// ─── CRM ──────────────────────────────────────────────────────────────────

export interface Client {
  id: string;
  organization_id: string;
  name: string;
  phone: string | null;
  email: string | null;
  document: string | null;
  notes: string | null;
  created_at: string;
  archived_at: string | null;
}

export interface Property {
  id: string;
  organization_id: string;
  client_id: string;
  label: string;
  address: string | null;
  notes: string | null;
  created_at: string;
}

/** null = the table doesn't exist yet (migration 018 not applied) */
export const getClients = cache(async (orgId: string): Promise<Client[] | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("clients")
    .select("id, organization_id, name, phone, email, document, notes, created_at, archived_at")
    .eq("organization_id", orgId)
    .order("name", { ascending: true });
  if (error) return null;
  return data ?? [];
});

export const getClient = cache(async (id: string): Promise<Client | null> => {
  const supabase = await createClient();
  const { data } = await supabase
    .from("clients")
    .select("id, organization_id, name, phone, email, document, notes, created_at, archived_at")
    .eq("id", id)
    .maybeSingle();
  return data;
});

export const getProperties = cache(async (orgId: string): Promise<Property[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("properties")
    .select("id, organization_id, client_id, label, address, notes, created_at")
    .eq("organization_id", orgId)
    .order("created_at", { ascending: true });
  if (error) return [];
  return data ?? [];
});

export const getProperty = cache(async (id: string): Promise<Property | null> => {
  const supabase = await createClient();
  const { data } = await supabase
    .from("properties")
    .select("id, organization_id, client_id, label, address, notes, created_at")
    .eq("id", id)
    .maybeSingle();
  return data;
});

export interface OrgPool {
  id: string;
  name: string;
  volume: number;
  type: string;
  property_id: string | null;
}

export const getOrgPools = cache(async (orgId: string): Promise<OrgPool[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("pools")
    .select("id, name, volume, type, property_id")
    .eq("organization_id", orgId)
    .order("name", { ascending: true });
  if (error) return [];
  return data ?? [];
});

// ─── Visits ──────────────────────────────────────────────────────────────

export interface Visit {
  id: string;
  organization_id: string;
  pool_id: string;
  technician_id: string | null;
  scheduled_for: string;
  status: VisitStatus;
  check_in_at: string | null;
  check_out_at: string | null;
  before_measurement_id: string | null;
  after_measurement_id: string | null;
  checklist: string[];
  notes: string | null;
  report_path: string | null;
  report_generated_at: string | null;
  created_at: string;
}

const VISIT_COLUMNS =
  "id, organization_id, pool_id, technician_id, scheduled_for, status, check_in_at, check_out_at, before_measurement_id, after_measurement_id, checklist, notes, report_path, report_generated_at, created_at";

/** Visits of the company in [from, to). `technicianId` narrows to one person */
export const getVisits = cache(
  async (orgId: string, from: string, to: string, technicianId?: string): Promise<Visit[] | null> => {
    const supabase = await createClient();
    let q = supabase
      .from("service_visits")
      .select(VISIT_COLUMNS)
      .eq("organization_id", orgId)
      .gte("scheduled_for", from)
      .lt("scheduled_for", to)
      .order("scheduled_for", { ascending: true });
    if (technicianId) q = q.eq("technician_id", technicianId);
    const { data, error } = await q;
    if (error) return null;
    return data ?? [];
  }
);

/** Scheduled visits whose time already passed (still without check-in) */
export const getOverdueVisits = cache(async (orgId: string, before: string, technicianId?: string): Promise<Visit[]> => {
  const supabase = await createClient();
  let q = supabase
    .from("service_visits")
    .select(VISIT_COLUMNS)
    .eq("organization_id", orgId)
    .eq("status", "scheduled")
    .lt("scheduled_for", before)
    .order("scheduled_for", { ascending: true })
    .limit(50);
  if (technicianId) q = q.eq("technician_id", technicianId);
  const { data, error } = await q;
  if (error) return [];
  return data ?? [];
});

export const getVisit = cache(async (id: string): Promise<Visit | null> => {
  const supabase = await createClient();
  const { data } = await supabase.from("service_visits").select(VISIT_COLUMNS).eq("id", id).maybeSingle();
  return data;
});

export const getPoolVisits = cache(async (poolId: string, limit = 10): Promise<Visit[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("service_visits")
    .select(VISIT_COLUMNS)
    .eq("pool_id", poolId)
    .order("scheduled_for", { ascending: false })
    .limit(limit);
  if (error) return [];
  return data ?? [];
});

export interface VisitApplication {
  product_name: string;
  quantity_used: number;
  unit: string;
  applied_at: string;
}

/** Products applied to the visit's pool between check-in and check-out, by anyone */
export const getVisitApplications = cache(async (visitId: string): Promise<VisitApplication[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("visit_applications", { p_visit_id: visitId });
  if (error) return [];
  return data ?? [];
});
