"use server";
import { createClient } from "@/lib/supabase/server";
import { requirePoolAccess } from "@/lib/supabase/access";
import { revalidatePath } from "next/cache";
import { idSchema, parse, parseForm } from "@/lib/validation/common";
import { taskSchema } from "@/lib/validation/schemas";
import { dbErrorMessage } from "@/lib/supabase/errors";

type Result = { error: string } | undefined;

// Write access of the caller can't be told from a 0-row UPDATE/DELETE (RLS), so say both
const NOT_FOUND = "Tarefa não encontrada, ou você não pode alterá-la.";

/** Migration 021 not applied: PostgREST doesn't know the pool_id column */
function missingPoolColumn(error: { code?: string; message: string } | null) {
  return error?.code === "PGRST204" && error.message.includes("pool_id");
}

function revalidate() {
  revalidatePath("/tarefas");
  revalidatePath("/");
}

export async function addTask(formData: FormData): Promise<Result> {
  const input = parseForm(taskSchema, formData);
  if (!input.ok) return { error: input.error };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Não autenticado" };

  const { pool_id, ...fields } = input.data;
  if (pool_id) {
    const access = await requirePoolAccess(supabase, pool_id, "write");
    if (!access.ok) return { error: access.error };
  }

  let { error } = await supabase.from("tasks").insert({ user_id: user.id, pool_id, ...fields });
  if (missingPoolColumn(error)) ({ error } = await supabase.from("tasks").insert({ user_id: user.id, ...fields }));

  if (error) return { error: dbErrorMessage(error) };
  revalidate();
}

export async function updateTask(taskId: string, formData: FormData): Promise<Result> {
  const parsedId = parse(idSchema, taskId);
  if (!parsedId.ok) return { error: parsedId.error };
  const input = parseForm(taskSchema, formData);
  if (!input.ok) return { error: input.error };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Não autenticado" };

  // Moving into a pool needs write access there; leaving the current one is checked by RLS
  if (input.data.pool_id) {
    const access = await requirePoolAccess(supabase, input.data.pool_id, "write");
    if (!access.ok) return { error: access.error };
  }

  let { data, error } = await supabase.from("tasks").update(input.data).eq("id", parsedId.data).select("id");
  if (missingPoolColumn(error)) {
    const fields: Omit<typeof input.data, "pool_id"> & { pool_id?: string | null } = { ...input.data };
    delete fields.pool_id;
    ({ data, error } = await supabase.from("tasks").update(fields).eq("id", parsedId.data).select("id"));
  }

  // A personal task moved into someone else's list fails the policy check
  if (error?.code === "42501") return { error: "Só quem criou a tarefa pode deixá-la sem piscina." };
  if (error) return { error: dbErrorMessage(error) };
  if (!data?.length) return { error: NOT_FOUND };
  revalidate();
}

export async function deleteTask(taskId: string): Promise<Result> {
  if (!parse(idSchema, taskId).ok) return { error: "Identificador inválido" };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Não autenticado" };

  const { data, error } = await supabase.from("tasks").delete().eq("id", taskId).select("id");

  if (error) return { error: dbErrorMessage(error) };
  if (!data?.length) return { error: NOT_FOUND };
  revalidate();
}

export async function completeTask(taskId: string): Promise<Result> {
  if (!parse(idSchema, taskId).ok) return { error: "Identificador inválido" };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Não autenticado" };

  const { data, error } = await supabase
    .from("tasks")
    .update({ status: "concluida" })
    .eq("id", taskId)
    .select("id");

  if (error) return { error: dbErrorMessage(error) };
  if (!data?.length) return { error: NOT_FOUND };
  revalidate();
}
