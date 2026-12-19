"use server";
import { createClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { parseForm } from "@/lib/validation/common";
import { passwordResetRequestSchema, signInSchema, signUpSchema } from "@/lib/validation/schemas";
import { safeNextPath } from "@/lib/sharing";
import { authErrorLog, authErrorMessage } from "@/lib/auth/errors";
import { log } from "@/lib/logger";
import { authCallbackUrl, RESET_PATH } from "@/lib/auth/recovery";

export async function signInWithEmail(formData: FormData) {
  const input = parseForm(signInSchema, formData);
  if (!input.ok) return { error: input.error };
  const { email, password } = input.data;
  const supabase = await createClient();

  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    log({ level: "warn", action: "auth.signIn", ...authErrorLog(error) });
    return { error: authErrorMessage(error) };
  }
  // Never show pages kept in the client cache from another account
  revalidatePath("/", "layout");
  redirect(safeNextPath(formData.get("next")));
}

export async function signUpWithEmail(formData: FormData) {
  const input = parseForm(signUpSchema, formData);
  if (!input.ok) return { error: input.error };
  const { email, password } = input.data;
  const supabase = await createClient();

  const { error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      emailRedirectTo: authCallbackUrl(safeNextPath(formData.get("next"))),
    },
  });
  if (error) {
    log({ level: "warn", action: "auth.signUp", ...authErrorLog(error) });
    return { error: authErrorMessage(error) };
  }
  return { message: "Confirme seu e-mail para continuar. Verifique sua caixa de entrada." };
}

/**
 * "Esqueci minha senha". The answer is the same whether the account exists or
 * not (Supabase does not tell either), so it cannot be used to find accounts.
 * The link opens /auth/callback, which signs in and sends to /redefinir-senha.
 */
export async function requestPasswordReset(formData: FormData): Promise<{ error: string } | { message: string }> {
  const input = parseForm(passwordResetRequestSchema, formData);
  if (!input.ok) return { error: input.error };
  const supabase = await createClient();

  const { error } = await supabase.auth.resetPasswordForEmail(input.data.email, {
    redirectTo: authCallbackUrl(RESET_PATH),
  });
  if (error) {
    log({ level: "warn", action: "auth.resetPassword", ...authErrorLog(error) });
    return { error: authErrorMessage(error, "Não foi possível enviar o e-mail agora. Tente de novo em alguns minutos.") };
  }
  return {
    message:
      "Se houver uma conta com este e-mail, enviamos um link para criar uma nova senha. Abra o link neste mesmo navegador.",
  };
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  revalidatePath("/", "layout");
  redirect("/login");
}
