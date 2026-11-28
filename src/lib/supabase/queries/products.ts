import { cache } from "react";
import { createClient } from "../server";
import type { Product, ProductApplication, ProductDosageRule } from "@/types";

export const getProducts = cache(async (): Promise<Product[]> => {
  const supabase = await createClient();
  const { data } = await supabase
    .from("products")
    .select("*")
    .is("deleted_at", null)
    .order("name", { ascending: true });
  return (data ?? []) as Product[];
});

export const getDosageRules = cache(async (): Promise<ProductDosageRule[]> => {
  const supabase = await createClient();
  const { data } = await supabase
    .from("product_dosage_rules")
    .select("*")
    .eq("is_active", true);
  return (data ?? []) as ProductDosageRule[];
});

export const getApplications = cache(async (limit = 20): Promise<ProductApplication[]> => {
  const supabase = await createClient();
  const { data } = await supabase
    .from("product_applications")
    .select("*")
    .order("applied_at", { ascending: false })
    .limit(limit);
  return (data ?? []) as ProductApplication[];
});
