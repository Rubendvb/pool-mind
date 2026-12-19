"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { parse } from "@/lib/validation/common";
import { inviteTokenSchema } from "@/lib/validation/schemas";
import { dbErrorMessage } from "@/lib/supabase/errors";

export async function acceptTeamInvitation(token: string) {
  const t = parse(inviteTokenSchema, token);
  if (!t.ok) return { error: t.error };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("accept_org_invitation", { p_token: t.data });
  if (error || !data) return { error: dbErrorMessage(error, "Não foi possível aceitar o convite") };
  revalidatePath("/", "layout");
  return { organizationId: data };
}
