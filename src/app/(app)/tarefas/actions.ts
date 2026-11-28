"use server";
import { createClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import { idSchema, parse, parseForm } from "@/lib/validation/common";
import { taskSchema } from "@/lib/validation/schemas";

export async function addTask(formData: FormData) {
  const input = parseForm(taskSchema, formData);
  if (!input.ok) return { error: input.error };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Não autenticado" };

  const { error } = await supabase.from("tasks").insert({ user_id: user.id, ...input.data });

  if (error) return { error: error.message };
  revalidatePath("/tarefas");
}

export async function updateTask(taskId: string, formData: FormData) {
  const parsedId = parse(idSchema, taskId);
  if (!parsedId.ok) return { error: parsedId.error };
  const input = parseForm(taskSchema, formData);
  if (!input.ok) return { error: input.error };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Não autenticado" };

  const { error } = await supabase
    .from("tasks")
    .update(input.data)
    .eq("id", parsedId.data)
    .eq("user_id", user.id);

  if (error) return { error: error.message };
  revalidatePath("/tarefas");
  revalidatePath("/");
}

export async function deleteTask(taskId: string) {
  if (!parse(idSchema, taskId).ok) return { error: "Identificador inválido" };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Não autenticado" };

  const { error } = await supabase
    .from("tasks")
    .delete()
    .eq("id", taskId)
    .eq("user_id", user.id);

  if (error) return { error: error.message };
  revalidatePath("/tarefas");
  revalidatePath("/");
}

export async function completeTask(taskId: string) {
  if (!parse(idSchema, taskId).ok) return { error: "Identificador inválido" };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Não autenticado" };

  const { error } = await supabase
    .from("tasks")
    .update({ status: "concluida" })
    .eq("id", taskId)
    .eq("user_id", user.id);

  if (error) return { error: error.message };
  revalidatePath("/tarefas");
  revalidatePath("/");
}
