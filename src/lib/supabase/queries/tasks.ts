import { cache } from "react";
import { createClient } from "../server";
import { getTodayBrazil } from "@/lib/utils/date";

export const getTasks = cache(async () => {
  const supabase = await createClient();
  const today = getTodayBrazil();

  const { data } = await supabase
    .from("tasks")
    .select("*")
    .order("next_due", { ascending: true });

  return (data ?? []).map((t) => ({
    ...t,
    status:
      t.status === "pendente" && t.next_due < today
        ? ("atrasada" as const)
        : t.status,
  }));
});
