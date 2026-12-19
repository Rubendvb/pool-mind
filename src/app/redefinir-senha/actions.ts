"use server";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { parseForm } from "@/lib/validation/common";
import { newPasswordSchema } from "@/lib/validation/schemas";
import { authErrorLog, authErrorMessage } from "@/lib/auth/errors";
import { authCallbackUrl, hasRecoveryGrant, RECOVERY_COOKIE, RESET_PATH } from "@/lib/auth/recovery";
import { log } from "@/lib/logger";

const LINK_REQUIRED = "Para trocar a senha, abra o link que enviamos por e-mail (vale por 30 minutos).";

/**
 * Sets a new password. Only for a session opened by a recovery link in this
 * browser (cookie set by /auth/callback): a session alone, e.g. on an unlocked
 * phone, cannot change the password. The other sessions end afterwards.
 */
export async function updatePassword(formData: FormData): Promise<{ error: string } | { message: string }> {
  const input = parseForm(newPasswordSchema, formData);
  if (!input.ok) return { error: input.error };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Sessão expirada. Peça um novo link em “Esqueci minha senha”." };

  const cookieStore = await cookies();
  if (!hasRecoveryGrant(cookieStore.get(RECOVERY_COOKIE)?.value, user.id)) return { error: LINK_REQUIRED };

  const { error } = await supabase.auth.updateUser({ password: input.data.password });
  if (error) {
    log({ level: "warn", action: "auth.updatePassword", userId: user.id, ...authErrorLog(error) });
    return { error: authErrorMessage(error) };
  }
  // The link is used up
  cookieStore.delete({ name: RECOVERY_COOKIE, path: RESET_PATH });

  const { error: othersError } = await supabase.auth.signOut({ scope: "others" });
  if (othersError) {
    log({ level: "warn", action: "auth.signOutOthers", userId: user.id, ...authErrorLog(othersError) });
    return { message: "Senha alterada. Não foi possível encerrar as outras sessões: saia nos outros aparelhos." };
  }
  return { message: "Senha alterada. As sessões em outros aparelhos foram encerradas." };
}

/** Signed-in user asking to change the password: the link goes to the account's own e-mail */
export async function sendPasswordResetLink(): Promise<{ error: string } | { message: string }> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user?.email) return { error: "Sessão expirada. Entre de novo." };

  const { error } = await supabase.auth.resetPasswordForEmail(user.email, { redirectTo: authCallbackUrl(RESET_PATH) });
  if (error) {
    log({ level: "warn", action: "auth.sendResetLink", userId: user.id, ...authErrorLog(error) });
    return { error: authErrorMessage(error, "Não foi possível enviar o e-mail agora. Tente de novo em alguns minutos.") };
  }
  return { message: "Enviamos um link para o seu e-mail. Abra-o neste navegador para criar a nova senha." };
}
