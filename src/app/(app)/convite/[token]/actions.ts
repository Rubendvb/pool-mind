"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { setActivePoolCookie } from "@/lib/supabase/activePool";
import { parse } from "@/lib/validation/common";
import { inviteTokenSchema } from "@/lib/validation/schemas";
import { log } from "@/lib/logger";
import { dbErrorMessage } from "@/lib/supabase/errors";

/** Accepts a pool invitation (single use, checked in accept_pool_invitation) and opens the pool. */
export async function acceptInvitation(token: string) {
  const parsed = parse(inviteTokenSchema, token);
  if (!parsed.ok) return { error: parsed.error };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Não autenticado" };

  const { data: poolId, error } = await supabase.rpc("accept_pool_invitation", { p_token: parsed.data });
  if (error || !poolId) {
    log({ level: "warn", action: "acceptInvitation", userId: user.id, error: error?.message });
    return { error: dbErrorMessage(error, "Não foi possível aceitar o convite") };
  }

  await setActivePoolCookie(poolId);
  revalidatePath("/", "layout");
  redirect("/");
}
