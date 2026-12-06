import { cache } from "react";
import { getCurrentUser } from "./user";
import {
  getActiveOrg,
  getActiveOrgHint,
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
  /** The device has no valid cookie for this company yet (ProHeader saves it) */
  rememberOrg: boolean;
}

/** Active company + the current user, for /pro pages (null = no company yet) */
export const getProContext = cache(async (): Promise<ProContext | null> => {
  const user = await getCurrentUser();
  if (!user) return null;
  const [org, orgs, hint] = await Promise.all([getActiveOrg(), getBusinessOrgs(), getActiveOrgHint()]);
  if (!org) return null;
  return { org, orgs, userId: user.id, isAdmin: isOrgAdmin(org.role), rememberOrg: hint !== org.id };
});

/**
 * Runs `load` for the active company without waiting for getProContext(): it starts
 * at once with the id saved in the cookie and is used only when getProContext()
 * confirms that company (otherwise it runs again with the right one, or returns
 * null without a company). Same rules as forActivePool: `load` must use cache()d
 * reads, RLS applies to the early reads, a stale cookie only wastes them.
 */
export async function forActiveOrg<T>(load: (orgId: string, userId: string) => Promise<T>): Promise<T | null> {
  const [hint, user] = await Promise.all([getActiveOrgHint(), getCurrentUser()]);
  const early = hint && user ? load(hint, user.id) : null;
  early?.catch(() => {});
  const ctx = await getProContext();
  if (!ctx) return null;
  return early && ctx.org.id === hint ? early : load(ctx.org.id, ctx.userId);
}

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
