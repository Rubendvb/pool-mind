"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { ADMIN_ROLES, requireOrgRole } from "@/lib/supabase/access";
import { idSchema, optionalDate, parse, parseForm } from "@/lib/validation/common";
import { contractSchema, costSettingsSchema, visitFinancialsSchema } from "@/lib/validation/schemas";
import { dbErrorMessage } from "@/lib/supabase/errors";

// Money of the company: owners/admins only (RLS, migration 019). The tables
// allow UPDATE of some columns only, so there is no upsert (it would try to
// update the key): update first, insert when there was no row.

/** Default rates. Copied to each visit when it ends: past visits don't change */
export async function saveCostSettings(orgId: string, formData: FormData) {
  const org = parse(idSchema, orgId);
  if (!org.ok) return { error: org.error };
  const input = parseForm(costSettingsSchema, formData);
  if (!input.ok) return { error: input.error };

  const supabase = await createClient();
  const access = await requireOrgRole(supabase, org.data, ADMIN_ROLES);
  if (!access.ok) return { error: access.error };

  const { data, error } = await supabase
    .from("org_cost_settings")
    .update({ ...input.data, updated_at: new Date().toISOString() })
    .eq("organization_id", org.data)
    .select("organization_id");
  if (error) return { error: dbErrorMessage(error) };
  if (!data.length) {
    const { error: insertError } = await supabase
      .from("org_cost_settings")
      .insert({ organization_id: org.data, ...input.data });
    if (insertError) return { error: dbErrorMessage(insertError) };
  }
  revalidatePath("/pro/financeiro", "layout");
}

export async function saveVisitFinancials(visitId: string, formData: FormData) {
  const id = parse(idSchema, visitId);
  if (!id.ok) return { error: id.error };
  const input = parseForm(visitFinancialsSchema, formData);
  if (!input.ok) return { error: input.error };

  const supabase = await createClient();
  const { data: visit } = await supabase
    .from("service_visits")
    .select("organization_id, status")
    .eq("id", id.data)
    .maybeSingle();
  if (!visit) return { error: "Atendimento não encontrado" };
  const access = await requireOrgRole(supabase, visit.organization_id, ADMIN_ROLES);
  if (!access.ok) return { error: access.error };
  if (visit.status !== "done") return { error: "Finalize o atendimento antes de informar preço e custos." };

  const { data, error } = await supabase
    .from("visit_financials")
    .update(input.data)
    .eq("visit_id", id.data)
    .select("visit_id");
  if (error) return { error: dbErrorMessage(error) };
  if (!data.length) {
    // Finished before migration 019: no row yet (company and client come from the trigger)
    const { error: insertError } = await supabase.from("visit_financials").insert({
      visit_id: id.data,
      organization_id: visit.organization_id,
      ...input.data,
    });
    if (insertError) return { error: dbErrorMessage(insertError) };
  }
  revalidatePath("/pro/financeiro", "layout");
}

export async function createContract(clientId: string, formData: FormData) {
  const id = parse(idSchema, clientId);
  if (!id.ok) return { error: id.error };
  const input = parseForm(contractSchema, formData);
  if (!input.ok) return { error: input.error };

  const supabase = await createClient();
  const { data: client } = await supabase.from("clients").select("organization_id").eq("id", id.data).maybeSingle();
  if (!client) return { error: "Cliente não encontrado" };
  const access = await requireOrgRole(supabase, client.organization_id, ADMIN_ROLES);
  if (!access.ok) return { error: access.error };

  const { error } = await supabase.from("service_contracts").insert({
    organization_id: client.organization_id,
    client_id: id.data,
    created_by: access.userId,
    ...input.data,
  });
  if (error) return { error: dbErrorMessage(error) };
  revalidatePath("/pro", "layout");
}

type Supabase = Awaited<ReturnType<typeof createClient>>;

async function requireContractAdmin(supabase: Supabase, contractId: string) {
  const { data } = await supabase
    .from("service_contracts")
    .select("organization_id, starts_on")
    .eq("id", contractId)
    .maybeSingle();
  if (!data) return { ok: false as const, error: "Contrato não encontrado" };
  const access = await requireOrgRole(supabase, data.organization_id, ADMIN_ROLES);
  return access.ok ? { ...access, startsOn: data.starts_on } : access;
}

/** Sets the last day of the contract (blank = open-ended). The price never changes */
export async function setContractEnd(contractId: string, formData: FormData) {
  const id = parse(idSchema, contractId);
  if (!id.ok) return { error: id.error };
  const end = parse(optionalDate("Término"), formData.get("ends_on"));
  if (!end.ok) return { error: end.error };

  const supabase = await createClient();
  const access = await requireContractAdmin(supabase, id.data);
  if (!access.ok) return { error: access.error };
  if (end.data !== null && end.data < access.startsOn) return { error: "O término não pode ser antes do início" };

  const { data, error } = await supabase
    .from("service_contracts")
    .update({ ends_on: end.data })
    .eq("id", id.data)
    .select("id");
  if (error) return { error: dbErrorMessage(error) };
  if (!data.length) return { error: "Contrato não encontrado" };
  revalidatePath("/pro", "layout");
}

/** For a contract typed by mistake: deleting removes its revenue from every month */
export async function deleteContract(contractId: string) {
  const id = parse(idSchema, contractId);
  if (!id.ok) return { error: id.error };

  const supabase = await createClient();
  const access = await requireContractAdmin(supabase, id.data);
  if (!access.ok) return { error: access.error };

  const { data, error } = await supabase.from("service_contracts").delete().eq("id", id.data).select("id");
  if (error) return { error: dbErrorMessage(error) };
  if (!data.length) return { error: "Contrato não encontrado" };
  revalidatePath("/pro", "layout");
}
