"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requirePoolAccess } from "@/lib/supabase/access";
import { idSchema, parse } from "@/lib/validation/common";
import { sharePermissionSchema } from "@/lib/validation/schemas";
import { log } from "@/lib/logger";
import { dbErrorMessage } from "@/lib/supabase/errors";

// Managing who can see a pool. Every action re-checks 'manage' in the database
// before writing; RLS (migration 017) is the second line.

function revalidateSharing(poolId: string) {
  revalidatePath(`/piscinas/${poolId}/compartilhar`);
  revalidatePath(`/piscinas/${poolId}`);
}

/**
 * Creates a single-use invitation link (7 days). The plain token is returned
 * only here: the database keeps just its SHA-256.
 */
export async function createInvitation(poolId: string, permission: string) {
  const id = parse(idSchema, poolId);
  if (!id.ok) return { error: id.error };
  const perm = parse(sharePermissionSchema, permission);
  if (!perm.ok) return { error: perm.error };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Não autenticado" };
  const access = await requirePoolAccess(supabase, id.data, "manage");
  if (!access.ok) return { error: access.error };

  const { data, error } = await supabase.rpc("create_pool_invitation", { p_pool_id: id.data, p_permission: perm.data });
  const invitation = data?.[0];
  if (error || !invitation) {
    log({ level: "error", action: "createInvitation", userId: user.id, poolId, error: error?.message });
    return { error: dbErrorMessage(error, "Não foi possível criar o convite") };
  }
  revalidateSharing(id.data);
  return { token: invitation.token, expiresAt: invitation.expires_at };
}

export async function revokeInvitation(poolId: string, invitationId: string) {
  const pool = parse(idSchema, poolId);
  if (!pool.ok) return { error: pool.error };
  const inv = parse(idSchema, invitationId);
  if (!inv.ok) return { error: inv.error };

  const supabase = await createClient();
  const access = await requirePoolAccess(supabase, pool.data, "manage");
  if (!access.ok) return { error: access.error };

  const { data, error } = await supabase
    .from("pool_invitations")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", inv.data)
    .eq("pool_id", pool.data)
    .is("accepted_at", null)
    .is("revoked_at", null)
    .select("id");
  if (error) return { error: dbErrorMessage(error) };
  if (!data?.length) return { error: "Convite não encontrado ou já usado" };
  revalidateSharing(pool.data);
}

export async function updateMemberPermission(poolId: string, memberId: string, permission: string) {
  const pool = parse(idSchema, poolId);
  if (!pool.ok) return { error: pool.error };
  const member = parse(idSchema, memberId);
  if (!member.ok) return { error: member.error };
  const perm = parse(sharePermissionSchema, permission);
  if (!perm.ok) return { error: perm.error };

  const supabase = await createClient();
  const access = await requirePoolAccess(supabase, pool.data, "manage");
  if (!access.ok) return { error: access.error };

  const { data, error } = await supabase
    .from("pool_shares")
    .update({ permission: perm.data })
    .eq("pool_id", pool.data)
    .eq("user_id", member.data)
    .select("user_id");
  if (error) return { error: dbErrorMessage(error) };
  if (!data?.length) return { error: "Pessoa não encontrada entre os convidados" };
  revalidateSharing(pool.data);
}

export async function removeMember(poolId: string, memberId: string) {
  const pool = parse(idSchema, poolId);
  if (!pool.ok) return { error: pool.error };
  const member = parse(idSchema, memberId);
  if (!member.ok) return { error: member.error };

  const supabase = await createClient();
  const access = await requirePoolAccess(supabase, pool.data, "manage");
  if (!access.ok) return { error: access.error };

  const { data, error } = await supabase
    .from("pool_shares")
    .delete()
    .eq("pool_id", pool.data)
    .eq("user_id", member.data)
    .select("user_id");
  if (error) return { error: dbErrorMessage(error) };
  if (!data?.length) return { error: "Pessoa não encontrada entre os convidados" };
  revalidateSharing(pool.data);
}
