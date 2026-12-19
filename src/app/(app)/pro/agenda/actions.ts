"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { ADMIN_ROLES, requireOrgRole, STAFF_ROLES } from "@/lib/supabase/access";
import { fromLocalInput } from "@/lib/fieldService";
import { idSchema, optionalIdSchema, parse, parseForm } from "@/lib/validation/common";
import { visitScheduleSchema } from "@/lib/validation/schemas";
import { log } from "@/lib/logger";
import { dbErrorMessage } from "@/lib/supabase/errors";

type Supabase = Awaited<ReturnType<typeof createClient>>;

// Scheduling. Staff schedule visits (a technician only for themself or
// unassigned); admins reassign, reschedule and cancel any visit. The visit's
// organization always comes from the pool (trigger, migration 018).

function revalidateAgenda(visitId?: string) {
  revalidatePath("/pro", "layout");
  if (visitId) revalidatePath(`/pro/atendimentos/${visitId}`);
}

async function visitOrg(supabase: Supabase, visitId: string) {
  const { data } = await supabase
    .from("service_visits")
    .select("organization_id, status, technician_id")
    .eq("id", visitId)
    .maybeSingle();
  return data;
}

export async function scheduleVisit(formData: FormData) {
  const input = parseForm(visitScheduleSchema, formData);
  if (!input.ok) return { error: input.error };

  const supabase = await createClient();
  const { data: pool } = await supabase.from("pools").select("organization_id").eq("id", input.data.pool_id).maybeSingle();
  if (!pool) return { error: "Piscina não encontrada" };
  const access = await requireOrgRole(supabase, pool.organization_id, STAFF_ROLES);
  if (!access.ok) return { error: access.error };
  if (access.role === "technician" && input.data.technician_id && input.data.technician_id !== access.userId) {
    return { error: "Técnicos agendam só para si mesmos. Peça a um administrador para atribuir a outra pessoa." };
  }

  const { data, error } = await supabase
    .from("service_visits")
    .insert({ ...input.data, created_by: access.userId })
    .select("id")
    .single();
  if (error || !data) {
    log({ level: "error", action: "scheduleVisit", userId: access.userId, error: error?.message });
    return { error: dbErrorMessage(error, "Não foi possível agendar") };
  }
  revalidateAgenda();
  return { id: data.id };
}

export async function rescheduleVisit(visitId: string, scheduledFor: string, technicianId: string | null) {
  const id = parse(idSchema, visitId);
  if (!id.ok) return { error: id.error };
  const when = fromLocalInput(scheduledFor);
  if (!when) return { error: "Data e hora inválidas" };
  const tech = parse(optionalIdSchema, technicianId);
  if (!tech.ok) return { error: tech.error };

  const supabase = await createClient();
  const visit = await visitOrg(supabase, id.data);
  if (!visit) return { error: "Atendimento não encontrado" };
  if (visit.status !== "scheduled") return { error: "Só atendimentos ainda não iniciados podem ser reagendados." };
  const access = await requireOrgRole(supabase, visit.organization_id, ADMIN_ROLES);
  if (!access.ok) return { error: access.error };

  const { data, error } = await supabase
    .from("service_visits")
    .update({ scheduled_for: when, technician_id: tech.data })
    .eq("id", id.data)
    .select("id");
  if (error) return { error: dbErrorMessage(error) };
  if (!data?.length) return { error: "Atendimento não encontrado" };
  revalidateAgenda(id.data);
}

export async function cancelVisit(visitId: string) {
  const id = parse(idSchema, visitId);
  if (!id.ok) return { error: id.error };

  const supabase = await createClient();
  const visit = await visitOrg(supabase, id.data);
  if (!visit) return { error: "Atendimento não encontrado" };
  if (visit.status === "done") return { error: "Atendimento concluído não pode ser cancelado." };
  const access = await requireOrgRole(supabase, visit.organization_id, ADMIN_ROLES);
  if (!access.ok) return { error: access.error };

  const { data, error } = await supabase
    .from("service_visits")
    .update({ status: "cancelled" })
    .eq("id", id.data)
    .neq("status", "done")
    .select("id");
  if (error) return { error: dbErrorMessage(error) };
  if (!data?.length) return { error: "Atendimento não encontrado" };
  revalidateAgenda(id.data);
}
