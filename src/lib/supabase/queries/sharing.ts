import { cache } from "react";
import { createClient } from "../server";
import { isInviteToken, type PoolAccess } from "@/lib/sharing";

/**
 * Access of the current user to every pool they can see (one RPC).
 * If the call fails (migration 017 not applied yet), every visible pool is the
 * user's own — the pre-017 RLS only shows those — so it falls back to "manage".
 */
export const getPoolAccessMap = cache(async (): Promise<Record<string, PoolAccess> | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_pool_access");
  if (error) return null;
  return Object.fromEntries((data ?? []).map((r) => [r.pool_id, r.access]));
});

/** Access to one pool: null when the pool isn't visible */
export const getPoolAccess = cache(async (poolId: string): Promise<PoolAccess | null> => {
  const map = await getPoolAccessMap();
  if (map === null) return "manage";
  return map[poolId] ?? null;
});

export interface PoolMember {
  user_id: string;
  email: string | null;
  access: PoolAccess;
  via: "organization" | "share";
}

/** Members of a pool (managers see everyone; others see managers + themselves) */
export const getPoolMembers = cache(async (poolId: string): Promise<PoolMember[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("pool_members", { p_pool_id: poolId });
  if (error) return [];
  return data ?? [];
});

export interface PendingInvitation {
  id: string;
  permission: "read" | "write";
  created_at: string;
  expires_at: string;
}

/** Invitations not yet accepted, revoked or expired (RLS: managers only) */
export const getPendingInvitations = cache(async (poolId: string): Promise<PendingInvitation[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("pool_invitations")
    .select("id, permission, created_at, expires_at")
    .eq("pool_id", poolId)
    .is("accepted_at", null)
    .is("revoked_at", null)
    .gt("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false });
  if (error) return [];
  return data ?? [];
});

export interface InvitationPreview {
  pool_id: string;
  pool_name: string;
  permission: "read" | "write";
  inviter_email: string | null;
  expires_at: string;
  status: "valid" | "expired" | "used" | "revoked" | "member";
}

/** What the invitee sees before accepting (null = unknown token) */
export const getInvitationPreview = cache(async (token: string): Promise<InvitationPreview | null> => {
  if (!isInviteToken(token)) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_pool_invitation", { p_token: token });
  if (error) return null;
  return data?.[0] ?? null;
});
