"use server";
import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { parseForm } from "@/lib/validation/common";
import { signInSchema, signUpSchema } from "@/lib/validation/schemas";

export async function signInWithEmail(formData: FormData) {
  const input = parseForm(signInSchema, formData);
  if (!input.ok) return { error: input.error };
  const { email, password } = input.data;
  const supabase = await createClient();

  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) return { error: error.message };
  redirect("/");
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
      emailRedirectTo: `${process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"}/auth/callback`,
    },
  });
  if (error) return { error: error.message };
  return { message: "Confirme seu e-mail para continuar. Verifique sua caixa de entrada." };
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
