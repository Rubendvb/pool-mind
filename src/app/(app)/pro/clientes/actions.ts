"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { ADMIN_ROLES, requireOrgRole } from "@/lib/supabase/access";
import { idSchema, optionalIdSchema, parse, parseForm } from "@/lib/validation/common";
import { clientSchema, propertySchema } from "@/lib/validation/schemas";
import { log } from "@/lib/logger";
import { dbErrorMessage } from "@/lib/supabase/errors";

type Supabase = Awaited<ReturnType<typeof createClient>>;

// CRM: owners/admins write; technicians only read (RLS, migration 018).

async function clientOrg(supabase: Supabase, clientId: string) {
  const { data } = await supabase.from("clients").select("organization_id").eq("id", clientId).maybeSingle();
  return data?.organization_id ?? null;
}

export async function createClientRecord(orgId: string, formData: FormData) {
  const org = parse(idSchema, orgId);
  if (!org.ok) return { error: org.error };
  const input = parseForm(clientSchema, formData);
  if (!input.ok) return { error: input.error };

  const supabase = await createClient();
  const access = await requireOrgRole(supabase, org.data, ADMIN_ROLES);
  if (!access.ok) return { error: access.error };

  const { data, error } = await supabase
    .from("clients")
    .insert({ organization_id: org.data, created_by: access.userId, ...input.data })
    .select("id")
    .single();
  if (error || !data) {
    log({ level: "error", action: "createClient", userId: access.userId, error: error?.message });
    return { error: dbErrorMessage(error, "Não foi possível cadastrar o cliente") };
  }
  revalidatePath("/pro/clientes");
  return { id: data.id };
}

export async function updateClientRecord(clientId: string, formData: FormData) {
  const id = parse(idSchema, clientId);
  if (!id.ok) return { error: id.error };
  const input = parseForm(clientSchema, formData);
  if (!input.ok) return { error: input.error };

  const supabase = await createClient();
  const orgId = await clientOrg(supabase, id.data);
  if (!orgId) return { error: "Cliente não encontrado" };
  const access = await requireOrgRole(supabase, orgId, ADMIN_ROLES);
  if (!access.ok) return { error: access.error };

  const { data, error } = await supabase.from("clients").update(input.data).eq("id", id.data).select("id");
  if (error) return { error: dbErrorMessage(error) };
  if (!data?.length) return { error: "Cliente não encontrado" };
  revalidatePath("/pro/clientes");
  revalidatePath(`/pro/clientes/${id.data}`);
}

/** Archive (hide from lists) or restore. Deleting would cascade to properties. */
export async function setClientArchived(clientId: string, archived: boolean) {
  const id = parse(idSchema, clientId);
  if (!id.ok) return { error: id.error };

  const supabase = await createClient();
  const orgId = await clientOrg(supabase, id.data);
  if (!orgId) return { error: "Cliente não encontrado" };
  const access = await requireOrgRole(supabase, orgId, ADMIN_ROLES);
  if (!access.ok) return { error: access.error };

  const { error } = await supabase
    .from("clients")
    .update({ archived_at: archived ? new Date().toISOString() : null })
    .eq("id", id.data);
  if (error) return { error: dbErrorMessage(error) };
  revalidatePath("/pro/clientes");
  revalidatePath(`/pro/clientes/${id.data}`);
}

export async function createProperty(clientId: string, formData: FormData) {
  const id = parse(idSchema, clientId);
  if (!id.ok) return { error: id.error };
  const input = parseForm(propertySchema, formData);
  if (!input.ok) return { error: input.error };

  const supabase = await createClient();
  const orgId = await clientOrg(supabase, id.data);
  if (!orgId) return { error: "Cliente não encontrado" };
  const access = await requireOrgRole(supabase, orgId, ADMIN_ROLES);
  if (!access.ok) return { error: access.error };

  // organization_id comes from the client (trigger)
  const { error } = await supabase
    .from("properties")
    .insert({ client_id: id.data, created_by: access.userId, ...input.data });
  if (error) return { error: dbErrorMessage(error) };
  revalidatePath(`/pro/clientes/${id.data}`);
}

export async function updateProperty(propertyId: string, formData: FormData) {
  const id = parse(idSchema, propertyId);
  if (!id.ok) return { error: id.error };
  const input = parseForm(propertySchema, formData);
  if (!input.ok) return { error: input.error };

  const supabase = await createClient();
  const { data: prop } = await supabase
    .from("properties")
    .select("organization_id, client_id")
    .eq("id", id.data)
    .maybeSingle();
  if (!prop) return { error: "Imóvel não encontrado" };
  const access = await requireOrgRole(supabase, prop.organization_id, ADMIN_ROLES);
  if (!access.ok) return { error: access.error };

  const { error } = await supabase.from("properties").update(input.data).eq("id", id.data);
  if (error) return { error: dbErrorMessage(error) };
  revalidatePath(`/pro/clientes/${prop.client_id}`);
}

/**
 * Links a company pool to a property (or unlinks it with propertyId = null).
 * The trigger rejects a property of another organization.
 */
export async function linkPoolToProperty(poolId: string, propertyId: string | null) {
  const pool = parse(idSchema, poolId);
  if (!pool.ok) return { error: pool.error };
  const property = parse(optionalIdSchema, propertyId);
  if (!property.ok) return { error: property.error };

  const supabase = await createClient();
  const { data: row } = await supabase.from("pools").select("organization_id").eq("id", pool.data).maybeSingle();
  if (!row) return { error: "Piscina não encontrada" };
  const access = await requireOrgRole(supabase, row.organization_id, ADMIN_ROLES);
  if (!access.ok) return { error: access.error };

  const { data, error } = await supabase
    .from("pools")
    .update({ property_id: property.data })
    .eq("id", pool.data)
    .select("id");
  if (error) return { error: dbErrorMessage(error) };
  if (!data?.length) return { error: "Piscina não encontrada" };
  revalidatePath("/pro/clientes", "layout");
}
