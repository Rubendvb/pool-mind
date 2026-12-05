import Link from "next/link";
import { TaskItem } from "@/components/tasks/TaskItem";
import { getTasks } from "@/lib/supabase/queries";
import type { TaskPoolOption } from "@/components/tasks/TaskPoolField";

/** `pool`: the active pool, or null when the user can't write to it */
export async function TasksPreview({ poolId, pool }: { poolId: string; pool: TaskPoolOption | null }) {
  const tasks = await getTasks(poolId);
  const urgent = tasks
    .filter((t) => t.status === "atrasada" || t.status === "pendente")
    .slice(0, 3);

  if (urgent.length === 0) return null;

  return (
    <section>
      <div className="flex items-center justify-between mb-2">
        <h2 className="text-xs font-semibold text-ocean-400 uppercase tracking-wider">
          Próximas Tarefas
        </h2>
        <Link href="/tarefas" className="text-xs text-ocean-600 hover:text-ocean-500">
          Ver todas →
        </Link>
      </div>
      <div className="glass px-4">
        {urgent.map((t) => (
          <TaskItem key={t.id} task={t} pool={pool} />
        ))}
      </div>
    </section>
  );
}
