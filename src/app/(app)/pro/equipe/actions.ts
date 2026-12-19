"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { ADMIN_ROLES, requireOrgRole, STAFF_ROLES } from "@/lib/supabase/access";
import { idSchema, parse } from "@/lib/validation/common";
import { teamRoleSchema } from "@/lib/validation/schemas";
import { log } from "@/lib/logger";
import { dbErrorMessage } from "@/lib/supabase/errors";

// Team of a company. The RPCs (migration 018) enforce who may invite, change
// roles or remove; these actions validate input and pre-check the role.

export async function createTeamInvitation(orgId: string, role: string) {
  const id = parse(idSchema, orgId);
  if (!id.ok) return { error: id.error };
  const r = parse(teamRoleSchema, role);
  if (!r.ok) return { error: r.error };

  const supabase = await createClient();
  const access = await requireOrgRole(supabase, id.data, ADMIN_ROLES);
  if (!access.ok) return { error: access.error };

  const { data, error } = await supabase.rpc("create_org_invitation", { p_org_id: id.data, p_role: r.data });
  const inv = data?.[0];
  if (error || !inv) {
    log({ level: "error", action: "createTeamInvitation", userId: access.userId, error: error?.message });
    return { error: dbErrorMessage(error, "Não foi possível criar o convite") };
  }
  revalidatePath("/pro/equipe");
  return { token: inv.token, expiresAt: inv.expires_at };
}

export async function revokeTeamInvitation(orgId: string, invitationId: string) {
  const org = parse(idSchema, orgId);
  if (!org.ok) return { error: org.error };
  const inv = parse(idSchema, invitationId);
  if (!inv.ok) return { error: inv.error };

  const supabase = await createClient();
  const access = await requireOrgRole(supabase, org.data, ADMIN_ROLES);
  if (!access.ok) return { error: access.error };

  const { data, error } = await supabase
    .from("org_invitations")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", inv.data)
    .eq("organization_id", org.data)
    .is("accepted_at", null)
    .is("revoked_at", null)
    .select("id");
  if (error) return { error: dbErrorMessage(error) };
  if (!data?.length) return { error: "Convite não encontrado ou já usado" };
  revalidatePath("/pro/equipe");
}

export async function setMemberRole(orgId: string, userId: string, role: string) {
  const org = parse(idSchema, orgId);
  if (!org.ok) return { error: org.error };
  const member = parse(idSchema, userId);
  if (!member.ok) return { error: member.error };
  const r = parse(teamRoleSchema, role);
  if (!r.ok) return { error: r.error };

  const supabase = await createClient();
  const access = await requireOrgRole(supabase, org.data, ["owner"]);
  if (!access.ok) return { error: "Só o(a) dono(a) da empresa altera papéis." };

  const { error } = await supabase.rpc("set_org_member_role", { p_org_id: org.data, p_user_id: member.data, p_role: r.data });
  if (error) return { error: dbErrorMessage(error) };
  revalidatePath("/pro/equipe");
}

/** Removes someone from the team, or leaves it (userId = self) */
export async function removeTeamMember(orgId: string, userId: string) {
  const org = parse(idSchema, orgId);
  if (!org.ok) return { error: org.error };
  const member = parse(idSchema, userId);
  if (!member.ok) return { error: member.error };

  const supabase = await createClient();
  const access = await requireOrgRole(supabase, org.data, STAFF_ROLES);
  if (!access.ok) return { error: access.error };

  const { error } = await supabase.rpc("remove_org_member", { p_org_id: org.data, p_user_id: member.data });
  if (error) return { error: dbErrorMessage(error) };
  revalidatePath("/pro", "layout");
  return { left: member.data === access.userId };
}
