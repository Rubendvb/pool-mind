"use server";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { ADMIN_ROLES, requireOrgRole, STAFF_ROLES } from "@/lib/supabase/access";
import { ACTIVE_ORG_COOKIE } from "@/lib/supabase/queries";
import { idSchema, parse, parseForm } from "@/lib/validation/common";
import { businessOrgSchema } from "@/lib/validation/schemas";
import { log } from "@/lib/logger";
import { dbErrorMessage } from "@/lib/supabase/errors";

const ONE_YEAR = 60 * 60 * 24 * 365;

async function saveActiveOrg(orgId: string) {
  (await cookies()).set(ACTIVE_ORG_COOKIE, orgId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: ONE_YEAR,
  });
}

export async function createCompany(formData: FormData) {
  const input = parseForm(businessOrgSchema, formData);
  if (!input.ok) return { error: input.error };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Não autenticado" };

  const { data, error } = await supabase.rpc("create_business_organization", { p_name: input.data.name });
  if (error || !data) {
    log({ level: "error", action: "createCompany", userId: user.id, error: error?.message });
    if (error?.code === "PGRST202") return { error: "Recurso indisponível: aplique a migration 018_field_service.sql." };
    return { error: dbErrorMessage(error, "Não foi possível criar a empresa") };
  }
  await saveActiveOrg(data);
  revalidatePath("/pro", "layout");
  return { id: data };
}

export async function renameCompany(orgId: string, formData: FormData) {
  const id = parse(idSchema, orgId);
  if (!id.ok) return { error: id.error };
  const input = parseForm(businessOrgSchema, formData);
  if (!input.ok) return { error: input.error };

  const supabase = await createClient();
  const role = await requireOrgRole(supabase, id.data, ADMIN_ROLES);
  if (!role.ok) return { error: role.error };

  const { data, error } = await supabase
    .from("organizations")
    .update({ name: input.data.name })
    .eq("id", id.data)
    .select("id");
  if (error) return { error: dbErrorMessage(error) };
  if (!data?.length) return { error: "Empresa não encontrada" };
  revalidatePath("/pro", "layout");
}

/**
 * Saves in the cookie the company getProContext() already chose when the device had
 * none (or a stale one), so the next /pro pages start its reads early (forActiveOrg).
 * Nothing on screen changes: no revalidation.
 */
export async function rememberActiveOrg(orgId: string): Promise<void> {
  const id = parse(idSchema, orgId);
  if (!id.ok) return;
  const supabase = await createClient();
  const role = await requireOrgRole(supabase, id.data, STAFF_ROLES);
  if (role.ok) await saveActiveOrg(id.data);
}

export async function setActiveOrg(orgId: string) {
  const id = parse(idSchema, orgId);
  if (!id.ok) return { error: id.error };
  const supabase = await createClient();
  const role = await requireOrgRole(supabase, id.data, STAFF_ROLES);
  if (!role.ok) return { error: role.error };
  await saveActiveOrg(id.data);
  revalidatePath("/pro", "layout");
}
