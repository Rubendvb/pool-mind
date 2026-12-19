"use server";
import { createClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import type { ProductDosageRule } from "@/types";
import { idSchema, optionalIdSchema, parse, parseForm } from "@/lib/validation/common";
import { ADMIN_ROLES, requireOrgRole } from "@/lib/supabase/access";
import { dosageRuleSchema, productSchema, productUpdateSchema } from "@/lib/validation/schemas";
import { z } from "zod";
import { dbErrorMessage } from "@/lib/supabase/errors";

const booleanSchema = z.boolean({ error: "Valor inválido" });

// Permissions come from RLS (migration 019): the owner of a personal product or
// an admin of the company. A blocked UPDATE touches 0 rows without an error, so
// every update checks the rows it got back.
const NOT_FOUND = "Produto não encontrado ou sem permissão";

function revalidateProducts() {
  revalidatePath("/produtos", "layout");
  revalidatePath("/pro", "layout");
  revalidatePath("/");
}

/** Creates a personal product, or one in the company's stock (admins) with `orgId` */
export async function addProduct(formData: FormData, orgId: string | null = null) {
  const org = parse(optionalIdSchema, orgId);
  if (!org.ok) return { error: org.error };
  const input = parseForm(productSchema, formData);
  if (!input.ok) return { error: input.error };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Não autenticado" };

  if (org.data) {
    const access = await requireOrgRole(supabase, org.data, ADMIN_ROLES);
    if (!access.ok) return { error: access.error };
  }

  const { error } = await supabase.from("products").insert({
    user_id: user.id,
    ...(org.data ? { organization_id: org.data } : {}),
    ...input.data,
    is_active: true,
  });

  if (error) return { error: dbErrorMessage(error) };
  revalidateProducts();
}

export async function updateProduct(id: string, formData: FormData) {
  const parsedId = parse(idSchema, id);
  if (!parsedId.ok) return { error: parsedId.error };
  const input = parseForm(productUpdateSchema, formData);
  if (!input.ok) return { error: input.error };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Não autenticado" };

  const { data: current } = await supabase.from("products").select("quantity").eq("id", parsedId.data).maybeSingle();
  if (!current) return { error: NOT_FOUND };
  // Tracked stock: the expiry comes from the lots (trigger), never from this form
  const { expiration_date, ...fields } = input.data;
  const changes = current.quantity === null ? { ...fields, expiration_date } : fields;

  const { data, error } = await supabase.from("products").update(changes).eq("id", parsedId.data).select("id");
  if (error) return { error: dbErrorMessage(error) };
  if (!data?.length) return { error: NOT_FOUND };
  revalidateProducts();
}

export async function deleteProduct(id: string) {
  const parsedId = parse(idSchema, id);
  if (!parsedId.ok) return { error: parsedId.error };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Não autenticado" };

  const { data, error } = await supabase
    .from("products")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", parsedId.data)
    .select("id");
  if (error) return { error: dbErrorMessage(error) };
  if (!data?.length) return { error: NOT_FOUND };
  revalidateProducts();
}

export async function getDosageRulesForProduct(productId: string): Promise<ProductDosageRule[]> {
  if (!parse(idSchema, productId).ok) return [];
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return [];
  const { data } = await supabase
    .from("product_dosage_rules")
    .select("*")
    .eq("product_id", productId)
    .order("created_at", { ascending: true });
  return (data ?? []) as ProductDosageRule[];
}

export async function addDosageRule(productId: string, formData: FormData) {
  const parsedId = parse(idSchema, productId);
  if (!parsedId.ok) return { error: parsedId.error };
  const input = parseForm(dosageRuleSchema, formData);
  if (!input.ok) return { error: input.error };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Não autenticado" };

  const { data, error } = await supabase
    .from("product_dosage_rules")
    .insert({ user_id: user.id, product_id: parsedId.data, ...input.data })
    .select()
    .single();

  if (error) return { error: dbErrorMessage(error) };
  revalidateProducts();
  return { data: data as ProductDosageRule };
}

export async function deleteDosageRule(id: string) {
  const parsedId = parse(idSchema, id);
  if (!parsedId.ok) return { error: parsedId.error };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Não autenticado" };

  const { data, error } = await supabase.from("product_dosage_rules").delete().eq("id", id).select("id");

  if (error) return { error: dbErrorMessage(error) };
  if (!data?.length) return { error: "Regra não encontrada ou sem permissão" };
  revalidateProducts();
}

export async function toggleDosageRule(id: string, isActive: boolean) {
  const parsedId = parse(idSchema, id);
  if (!parsedId.ok) return { error: parsedId.error };
  if (!parse(booleanSchema, isActive).ok) return { error: "Valor inválido" };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Não autenticado" };

  const { data, error } = await supabase
    .from("product_dosage_rules")
    .update({ is_active: isActive })
    .eq("id", id)
    .select("id");

  if (error) return { error: dbErrorMessage(error) };
  if (!data?.length) return { error: "Regra não encontrada ou sem permissão" };
  revalidateProducts();
}

export async function toggleProductActive(id: string, isActive: boolean) {
  const parsedId = parse(idSchema, id);
  if (!parsedId.ok) return { error: parsedId.error };
  if (!parse(booleanSchema, isActive).ok) return { error: "Valor inválido" };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Não autenticado" };

  const { data, error } = await supabase
    .from("products")
    .update({ is_active: isActive })
    .eq("id", id)
    .select("id");

  if (error) return { error: dbErrorMessage(error) };
  if (!data?.length) return { error: NOT_FOUND };
  revalidateProducts();
}
