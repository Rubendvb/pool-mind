"use server";
import { createClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import type { ProductDosageRule } from "@/types";
import { idSchema, parse, parseForm } from "@/lib/validation/common";
import { dosageRuleSchema, productSchema } from "@/lib/validation/schemas";
import { z } from "zod";

const booleanSchema = z.boolean({ error: "Valor inválido" });

export async function addProduct(formData: FormData) {
  const input = parseForm(productSchema, formData);
  if (!input.ok) return { error: input.error };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Não autenticado" };

  const { error } = await supabase.from("products").insert({
    user_id: user.id,
    ...input.data,
    is_active: true,
  });

  if (error) return { error: error.message };
  revalidatePath("/produtos");
  revalidatePath("/");
}

export async function updateProduct(id: string, formData: FormData) {
  const parsedId = parse(idSchema, id);
  if (!parsedId.ok) return { error: parsedId.error };
  const input = parseForm(productSchema, formData);
  if (!input.ok) return { error: input.error };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Não autenticado" };

  const { error } = await supabase
    .from("products")
    .update(input.data)
    .eq("id", parsedId.data)
    .eq("user_id", user.id);

  if (error) return { error: error.message };
  revalidatePath("/produtos");
  revalidatePath("/");
}

export async function deleteProduct(id: string) {
  const parsedId = parse(idSchema, id);
  if (!parsedId.ok) return { error: parsedId.error };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Não autenticado" };

  const { error } = await supabase
    .from("products")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", parsedId.data)
    .eq("user_id", user.id);
  if (error) return { error: error.message };
  revalidatePath("/produtos");
  revalidatePath("/");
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
    .eq("user_id", user.id)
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

  if (error) return { error: error.message };
  revalidatePath("/produtos");
  revalidatePath("/");
  return { data: data as ProductDosageRule };
}

export async function deleteDosageRule(id: string) {
  const parsedId = parse(idSchema, id);
  if (!parsedId.ok) return { error: parsedId.error };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Não autenticado" };

  const { error } = await supabase
    .from("product_dosage_rules")
    .delete()
    .eq("id", id)
    .eq("user_id", user.id);

  if (error) return { error: error.message };
  revalidatePath("/produtos");
  revalidatePath("/");
}

export async function toggleDosageRule(id: string, isActive: boolean) {
  const parsedId = parse(idSchema, id);
  if (!parsedId.ok) return { error: parsedId.error };
  if (!parse(booleanSchema, isActive).ok) return { error: "Valor inválido" };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Não autenticado" };

  const { error } = await supabase
    .from("product_dosage_rules")
    .update({ is_active: isActive })
    .eq("id", id)
    .eq("user_id", user.id);

  if (error) return { error: error.message };
  revalidatePath("/");
}

export async function toggleProductActive(id: string, isActive: boolean) {
  const parsedId = parse(idSchema, id);
  if (!parsedId.ok) return { error: parsedId.error };
  if (!parse(booleanSchema, isActive).ok) return { error: "Valor inválido" };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Não autenticado" };

  const { error } = await supabase
    .from("products")
    .update({ is_active: isActive })
    .eq("id", id)
    .eq("user_id", user.id);

  if (error) return { error: error.message };
  revalidatePath("/produtos");
  revalidatePath("/");
}
