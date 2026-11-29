import { cache } from "react";
import { createClient } from "../server";
import { productsForPool } from "@/lib/erp";
import type { Product, ProductApplication, ProductDosageRule } from "@/types";

/** Everything RLS lets the user see: their own products + their companies' stock */
export const getVisibleProducts = cache(async (): Promise<Product[]> => {
  const supabase = await createClient();
  const { data } = await supabase
    .from("products")
    .select("*")
    .is("deleted_at", null)
    .order("name", { ascending: true });
  return (data ?? []) as Product[];
});

/** The user's own products (company stock is never mixed in: see productsForPool) */
export const getProducts = cache(async (): Promise<Product[]> => {
  return (await getVisibleProducts()).filter((p) => !p.organization_id);
});

/** Products for the doses of a pool: the company's in a company pool, else the user's own */
export const getProductsForPool = cache(async (organizationId: string | null): Promise<Product[]> => {
  return productsForPool(await getVisibleProducts(), organizationId);
});

export const getCompanyProducts = cache(async (orgId: string): Promise<Product[]> => {
  return (await getVisibleProducts()).filter((p) => p.organization_id === orgId);
});

export const getProduct = cache(async (id: string): Promise<Product | null> => {
  return (await getVisibleProducts()).find((p) => p.id === id) ?? null;
});

export const getDosageRules = cache(async (): Promise<ProductDosageRule[]> => {
  const supabase = await createClient();
  const { data } = await supabase
    .from("product_dosage_rules")
    .select("*")
    .eq("is_active", true);
  return (data ?? []) as ProductDosageRule[];
});

/** The user's own spending: applications of company stock are the company's (Fase 14) */
export const getApplications = cache(async (limit = 20): Promise<ProductApplication[]> => {
  const supabase = await createClient();
  const base = () =>
    supabase.from("product_applications").select("*").order("applied_at", { ascending: false }).limit(limit);
  const { data, error } = await base().eq("company_stock", false);
  // 42703 = column missing: migration 019 not applied yet, nothing to leave out
  if (error?.code === "42703") return ((await base()).data ?? []) as ProductApplication[];
  return (data ?? []) as ProductApplication[];
});
