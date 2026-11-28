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

/** The pool, only when it belongs to the user (RLS is the second line, not the only one) */
async function ownPool(supabase: Supabase, userId: string, poolId: string) {
  const { data } = await supabase.from("pools").select("id").eq("id", poolId).eq("user_id", userId).maybeSingle();
  return data;
}

/** The equipment, only when it and its pool belong to the user */
async function ownEquipment(supabase: Supabase, userId: string, equipmentId: string) {
  const { data } = await supabase
    .from("pool_equipment")
    .select("id, pool_id, kind, name, filter_media")
    .eq("id", equipmentId)
    .eq("user_id", userId)
    .maybeSingle();
  if (!data) return null;
  const pool = await ownPool(supabase, userId, data.pool_id);
  if (!pool) return null;
  return data as { id: string; pool_id: string; kind: EquipmentKind; name: string; filter_media: FilterMedia | null };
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
  if (!(await ownPool(supabase, user.id, id.data))) return { error: "Piscina não encontrada" };

  const { error } = await supabase
    .from("pool_equipment")
    .insert({ user_id: user.id, pool_id: id.data, ...input.data });
  if (error) {
    log({ level: "error", action: "createEquipment", userId: user.id, poolId, error: error.message });
    return { error: error.message };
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
  const equipment = await ownEquipment(supabase, user.id, id.data);
  if (!equipment) return { error: "Equipamento não encontrado" };
  // The kind is fixed after creation (logs depend on it) and is not in the UPDATE grant
  const { kind, ...changes } = input.data;
  if (kind !== equipment.kind) return { error: "O tipo do equipamento não pode ser alterado" };

  const { error } = await supabase
    .from("pool_equipment")
    .update(changes)
    .eq("id", equipment.id)
    .eq("user_id", user.id);
  if (error) {
    log({ level: "error", action: "updateEquipment", userId: user.id, equipmentId, error: error.message });
    return { error: error.message };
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
  const equipment = await ownEquipment(supabase, user.id, id.data);
  if (!equipment) return { error: "Equipamento não encontrado" };

  const { error } = await supabase.from("pool_equipment").delete().eq("id", equipment.id).eq("user_id", user.id);
  if (error) {
    log({ level: "error", action: "deleteEquipment", userId: user.id, equipmentId, error: error.message });
    return { error: error.message };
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
  const equipment = await ownEquipment(supabase, user.id, id.data);
  if (!equipment) return { error: "Equipamento não encontrado" };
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
    return { error: error.message };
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
  const equipment = await ownEquipment(supabase, user.id, id.data);
  if (!equipment) return { error: "Equipamento não encontrado" };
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
    return { error: error.message };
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
  const equipment = await ownEquipment(supabase, user.id, id.data);
  if (!equipment) return { error: "Equipamento não encontrado" };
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
    return { error: error.message };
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

  const { error } = await supabase.from(LOG_TABLES[type]).delete().eq("id", id.data).eq("user_id", user.id);
  if (error) {
    log({ level: "error", action: "deleteEquipmentLog", userId: user.id, error: error.message });
    return { error: error.message };
  }
  revalidateEquipmentViews();
}

// ─── Tasks from presets ────────────────────────────────────────────────────

/**
 * Creates a normal recurring task (category "piscina") from a preset of the
 * equipment, due today. Refuses a duplicate with the same title.
 */
export async function createEquipmentTask(equipmentId: string, preset: string) {
  const input = parse(equipmentTaskSchema, { equipmentId, preset });
  if (!input.ok) return { error: input.error };

  const supabase = await createClient();
  const user = await currentUser(supabase);
  if (!user) return { error: "Não autenticado" };
  const equipment = await ownEquipment(supabase, user.id, input.data.equipmentId);
  if (!equipment) return { error: "Equipamento não encontrado" };
  if (!taskPresetsFor(equipment.kind, equipment.filter_media).includes(input.data.preset)) {
    return { error: "Essa tarefa não se aplica a este equipamento" };
  }

  // tasks have no pool_id: the title names the pool so two pools don't collide
  const { data: pool } = await supabase.from("pools").select("name").eq("id", equipment.pool_id).maybeSingle();
  const p = TASK_PRESETS[input.data.preset];
  const title = p.title(pool ? `${equipment.name} · ${pool.name}` : equipment.name).slice(0, 120);

  const { data: existing } = await supabase
    .from("tasks")
    .select("id")
    .eq("user_id", user.id)
    .eq("title", title)
    .limit(1);
  if (existing && existing.length > 0) return { error: "Essa tarefa já existe em Tarefas" };

  const { error } = await supabase.from("tasks").insert({
    user_id: user.id,
    title,
    category: "piscina",
    frequency: p.frequency,
    next_due: getTodayBrazil(),
  });
  if (error) {
    log({ level: "error", action: "createEquipmentTask", userId: user.id, equipmentId, error: error.message });
    return { error: error.message };
  }
  revalidatePath("/tarefas");
  revalidatePath("/");
}
