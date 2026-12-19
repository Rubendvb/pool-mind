"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { idSchema, parse, parseForm } from "@/lib/validation/common";
import {
  equipmentSchema,
  equipmentTaskSchema,
  maintenanceLogSchema,
  pressureLogSchema,
  runtimeLogSchema,
} from "@/lib/validation/schemas";
import { maintenanceKindsFor, TASK_PRESETS, taskPresetsFor } from "@/lib/equipment";
import type { EquipmentKind, FilterMedia } from "@/types";
import { getTodayBrazil } from "@/lib/utils/date";
import { log } from "@/lib/logger";
import { requirePoolAccess } from "@/lib/supabase/access";
import { dbErrorMessage } from "@/lib/supabase/errors";

type Supabase = Awaited<ReturnType<typeof createClient>>;

const LOG_TABLES = {
  pressure: "filter_pressure_logs",
  maintenance: "equipment_maintenance_logs",
  runtime: "pump_runtime_logs",
} as const;
export type EquipmentLogType = keyof typeof LOG_TABLES;

function revalidateEquipmentViews() {
  // Pool detail, equipment and filtration pages all read equipment
  revalidatePath("/piscinas", "layout");
}

async function currentUser(supabase: Supabase) {
  const { data: { user } } = await supabase.auth.getUser();
  return user;
}

type Equipment = { id: string; pool_id: string; kind: EquipmentKind; name: string; filter_media: FilterMedia | null };

/**
 * The equipment and the caller's access to its pool (own or shared), checked
 * by the database. RLS is the second line, not the only one: without this a
 * read-only member's UPDATE would silently touch 0 rows.
 */
async function equipmentWithAccess(
  supabase: Supabase,
  equipmentId: string,
  needed: "read" | "write"
): Promise<{ equipment: Equipment } | { error: string }> {
  const { data } = await supabase
    .from("pool_equipment")
    .select("id, pool_id, kind, name, filter_media")
    .eq("id", equipmentId)
    .maybeSingle();
  if (!data) return { error: "Equipamento não encontrado" };
  const access = await requirePoolAccess(supabase, data.pool_id, needed);
  if (!access.ok) return { error: access.error };
  return { equipment: data as Equipment };
}

// ─── Equipment CRUD ────────────────────────────────────────────────────────

export async function createEquipment(poolId: string, formData: FormData) {
  const id = parse(idSchema, poolId);
  if (!id.ok) return { error: id.error };
  const input = parseForm(equipmentSchema, formData);
  if (!input.ok) return { error: input.error };

  const supabase = await createClient();
  const user = await currentUser(supabase);
  if (!user) return { error: "Não autenticado" };
  const access = await requirePoolAccess(supabase, id.data, "write");
  if (!access.ok) return { error: access.error };

  const { error } = await supabase
    .from("pool_equipment")
    .insert({ user_id: user.id, pool_id: id.data, ...input.data });
  if (error) {
    log({ level: "error", action: "createEquipment", userId: user.id, poolId, error: error.message });
    return { error: dbErrorMessage(error) };
  }
  revalidateEquipmentViews();
}

export async function updateEquipment(equipmentId: string, formData: FormData) {
  const id = parse(idSchema, equipmentId);
  if (!id.ok) return { error: id.error };
  const input = parseForm(equipmentSchema, formData);
  if (!input.ok) return { error: input.error };

  const supabase = await createClient();
  const user = await currentUser(supabase);
  if (!user) return { error: "Não autenticado" };
  const found = await equipmentWithAccess(supabase, id.data, "write");
  if ("error" in found) return { error: found.error };
  const { equipment } = found;
  // The kind is fixed after creation (logs depend on it) and is not in the UPDATE grant
  const { kind, ...changes } = input.data;
  if (kind !== equipment.kind) return { error: "O tipo do equipamento não pode ser alterado" };

  const { error } = await supabase
    .from("pool_equipment")
    .update(changes)
    .eq("id", equipment.id);
  if (error) {
    log({ level: "error", action: "updateEquipment", userId: user.id, equipmentId, error: error.message });
    return { error: dbErrorMessage(error) };
  }
  revalidateEquipmentViews();
}

/** Deletes the equipment and (ON DELETE CASCADE) its logs. */
export async function deleteEquipment(equipmentId: string) {
  const id = parse(idSchema, equipmentId);
  if (!id.ok) return { error: id.error };

  const supabase = await createClient();
  const user = await currentUser(supabase);
  if (!user) return { error: "Não autenticado" };
  const found = await equipmentWithAccess(supabase, id.data, "write");
  if ("error" in found) return { error: found.error };
  const { equipment } = found;

  const { error } = await supabase.from("pool_equipment").delete().eq("id", equipment.id);
  if (error) {
    log({ level: "error", action: "deleteEquipment", userId: user.id, equipmentId, error: error.message });
    return { error: dbErrorMessage(error) };
  }
  revalidateEquipmentViews();
}

// ─── Logs ──────────────────────────────────────────────────────────────────

export async function addPressureLog(equipmentId: string, formData: FormData) {
  const id = parse(idSchema, equipmentId);
  if (!id.ok) return { error: id.error };
  const input = parseForm(pressureLogSchema, formData);
  if (!input.ok) return { error: input.error };

  const supabase = await createClient();
  const user = await currentUser(supabase);
  if (!user) return { error: "Não autenticado" };
  const found = await equipmentWithAccess(supabase, id.data, "write");
  if ("error" in found) return { error: found.error };
  const { equipment } = found;
  if (equipment.kind !== "filter") return { error: "A pressão é registrada no filtro" };

  const { error } = await supabase.from("filter_pressure_logs").insert({
    user_id: user.id,
    equipment_id: equipment.id,
    pressure_kgf: input.data.pressure_kgf,
    ...(input.data.measured_at ? { measured_at: input.data.measured_at } : {}),
    notes: input.data.notes,
  });
  if (error) {
    log({ level: "error", action: "addPressureLog", userId: user.id, equipmentId, error: error.message });
    return { error: dbErrorMessage(error) };
  }
  revalidateEquipmentViews();
}

export async function addMaintenanceLog(equipmentId: string, formData: FormData) {
  const id = parse(idSchema, equipmentId);
  if (!id.ok) return { error: id.error };
  const input = parseForm(maintenanceLogSchema, formData);
  if (!input.ok) return { error: input.error };

  const supabase = await createClient();
  const user = await currentUser(supabase);
  if (!user) return { error: "Não autenticado" };
  const found = await equipmentWithAccess(supabase, id.data, "write");
  if ("error" in found) return { error: found.error };
  const { equipment } = found;
  if (!maintenanceKindsFor(equipment.kind, equipment.filter_media).includes(input.data.kind)) {
    return { error: "Esse tipo de manutenção não se aplica a este equipamento" };
  }

  const { error } = await supabase.from("equipment_maintenance_logs").insert({
    user_id: user.id,
    equipment_id: equipment.id,
    kind: input.data.kind,
    ...(input.data.performed_at ? { performed_at: input.data.performed_at } : {}),
    notes: input.data.notes,
  });
  if (error) {
    log({ level: "error", action: "addMaintenanceLog", userId: user.id, equipmentId, error: error.message });
    return { error: dbErrorMessage(error) };
  }
  revalidateEquipmentViews();
}

export async function addRuntimeLog(equipmentId: string, formData: FormData) {
  const id = parse(idSchema, equipmentId);
  if (!id.ok) return { error: id.error };
  const input = parseForm(runtimeLogSchema, formData);
  if (!input.ok) return { error: input.error };

  const supabase = await createClient();
  const user = await currentUser(supabase);
  if (!user) return { error: "Não autenticado" };
  const found = await equipmentWithAccess(supabase, id.data, "write");
  if ("error" in found) return { error: found.error };
  const { equipment } = found;
  if (equipment.kind !== "pump") return { error: "As horas de funcionamento são registradas na bomba" };

  const { error } = await supabase.from("pump_runtime_logs").insert({
    user_id: user.id,
    equipment_id: equipment.id,
    ...input.data,
  });
  if (error) {
    // unique (equipment_id, run_date)
    if (error.code === "23505") {
      return { error: "Já existe um registro para esse dia. Exclua o anterior para corrigir." };
    }
    log({ level: "error", action: "addRuntimeLog", userId: user.id, equipmentId, error: error.message });
    return { error: dbErrorMessage(error) };
  }
  revalidateEquipmentViews();
}

/** Logs are append-only: a typo is fixed by deleting the entry and logging again. */
export async function deleteEquipmentLog(type: EquipmentLogType, logId: string) {
  if (!Object.hasOwn(LOG_TABLES, type)) return { error: "Registro inválido" };
  const id = parse(idSchema, logId);
  if (!id.ok) return { error: id.error };

  const supabase = await createClient();
  const user = await currentUser(supabase);
  if (!user) return { error: "Não autenticado" };

  // RLS: the author (while still a writer) or a pool manager
  const { data: deleted, error } = await supabase.from(LOG_TABLES[type]).delete().eq("id", id.data).select("id");
  if (error) {
    log({ level: "error", action: "deleteEquipmentLog", userId: user.id, error: error.message });
    return { error: dbErrorMessage(error) };
  }
  if (!deleted?.length) return { error: "Só quem registrou (ou quem administra a piscina) pode excluir este registro." };
  revalidateEquipmentViews();
}

// ─── Tasks from presets ────────────────────────────────────────────────────

/**
 * Creates a normal recurring task (category "piscina") of the equipment's pool
 * from a preset, due today. Refuses a duplicate with the same title in that pool.
 */
export async function createEquipmentTask(equipmentId: string, preset: string) {
  const input = parse(equipmentTaskSchema, { equipmentId, preset });
  if (!input.ok) return { error: input.error };

  const supabase = await createClient();
  const user = await currentUser(supabase);
  if (!user) return { error: "Não autenticado" };
  // The task belongs to the pool (migration 021): creating one needs write access there
  const found = await equipmentWithAccess(supabase, input.data.equipmentId, "write");
  if ("error" in found) return { error: found.error };
  const { equipment } = found;
  if (!taskPresetsFor(equipment.kind, equipment.filter_media).includes(input.data.preset)) {
    return { error: "Essa tarefa não se aplica a este equipamento" };
  }

  const p = TASK_PRESETS[input.data.preset];
  const title = p.title(equipment.name).slice(0, 120);

  // Before migration 021 (no pool_id column) this query errors and the check is skipped
  const { data: existing } = await supabase
    .from("tasks")
    .select("id")
    .eq("pool_id", equipment.pool_id)
    .eq("title", title)
    .limit(1);
  if (existing && existing.length > 0) return { error: "Essa tarefa já existe em Tarefas" };

  const task = {
    user_id: user.id,
    title,
    category: "piscina" as const,
    frequency: p.frequency,
    next_due: getTodayBrazil(),
  };
  let { error } = await supabase.from("tasks").insert({ ...task, pool_id: equipment.pool_id });
  if (error?.code === "PGRST204") ({ error } = await supabase.from("tasks").insert(task));
  if (error) {
    log({ level: "error", action: "createEquipmentTask", userId: user.id, equipmentId, error: error.message });
    return { error: dbErrorMessage(error) };
  }
  revalidatePath("/tarefas");
  revalidatePath("/");
}
