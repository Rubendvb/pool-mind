import { cache } from "react";
import { createClient } from "./server";
import {
  getActiveOrg,
  getBusinessOrgs,
  getClients,
  getOrgPools,
  getProperties,
  getTeam,
  type MyOrganization,
  type OrgPool,
} from "./queries";
import { isOrgAdmin } from "@/lib/fieldService";

export interface ProContext {
  org: MyOrganization;
  orgs: MyOrganization[];
  userId: string;
  isAdmin: boolean;
}

/** Active company + the current user, for /pro pages (null = no company yet) */
export const getProContext = cache(async (): Promise<ProContext | null> => {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const [org, orgs] = await Promise.all([getActiveOrg(), getBusinessOrgs()]);
  if (!org) return null;
  return { org, orgs, userId: user.id, isAdmin: isOrgAdmin(org.role) };
});

export interface PoolLabel extends OrgPool {
  clientId: string | null;
  clientName: string | null;
  propertyLabel: string | null;
  /** "Cliente · Imóvel" */
  group: string | null;
}

/** Company pools with their client/property names (for agenda, selects, lists) */
export const getLabeledPools = cache(async (orgId: string): Promise<PoolLabel[]> => {
  const [pools, properties, clients] = await Promise.all([getOrgPools(orgId), getProperties(orgId), getClients(orgId)]);
  return pools.map((p) => {
    const prop = properties.find((x) => x.id === p.property_id) ?? null;
    const client = prop ? (clients ?? []).find((c) => c.id === prop.client_id) ?? null : null;
    return {
      ...p,
      clientId: client?.id ?? null,
      clientName: client?.name ?? null,
      propertyLabel: prop?.label ?? null,
      group: client && prop ? `${client.name} · ${prop.label}` : null,
    };
  });
});

export const getTechOptions = cache(async (orgId: string) => {
  const team = await getTeam(orgId);
  return team.filter((m) => m.role !== "client");
});
