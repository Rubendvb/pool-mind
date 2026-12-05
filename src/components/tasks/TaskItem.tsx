import type { Task, TaskCategory, TaskFrequency } from "@/types";
import type { TaskPoolOption } from "./TaskPoolField";
import { CompleteTaskButton } from "./CompleteTaskButton";
import { EditTaskButton } from "./EditTaskButton";
import { DeleteTaskButton } from "./DeleteTaskButton";

const categoryIcon: Record<TaskCategory, string> = {
  piscina: "🏊",
  casa: "🏠",
  jardim: "🌿",
};

const frequencyLabel: Record<TaskFrequency, string> = {
  unica: "Única vez",
  diaria: "Diária",
  semanal: "Semanal",
  quinzenal: "Quinzenal",
  mensal: "Mensal",
};

const categoryColors: Record<TaskCategory, string> = {
  piscina: "text-ocean-400",
  casa: "text-ocean-300",
  jardim: "text-status-ok",
};

interface Props {
  task: Task;
  /** Active pool, when the user can write to it (offered in the edit form) */
  pool: TaskPoolOption | null;
}

export function TaskItem({ task, pool }: Props) {
  // A pool task follows the pool's access; a personal one is always the user's own
  const writable = task.pool_id === null || pool !== null;
  const due = new Date(task.next_due + "T00:00:00");
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const diffDays = Math.round((due.getTime() - now.getTime()) / 864e5);

  const dueLabel =
    task.status === "atrasada"
      ? `${Math.abs(diffDays)}d atrasado`
      : diffDays === 0
      ? "Hoje"
      : diffDays === 1
      ? "Amanhã"
      : `Em ${diffDays}d`;

  const dueColor =
    task.status === "atrasada"
      ? "text-status-danger"
      : diffDays <= 1
      ? "text-status-warning"
      : "text-ocean-400";

  // Só permite concluir tarefas do dia ou atrasadas
  const canComplete = task.status === "atrasada" || diffDays <= 0;

  return (
    <div className="flex items-center gap-3 py-3 border-b border-white/5 last:border-0">
      <div className="w-10 h-10 rounded-xl glass flex items-center justify-center text-xl flex-shrink-0">
        {categoryIcon[task.category]}
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-white truncate">{task.title}</p>
        <p className={`text-xs font-medium ${categoryColors[task.category]}`}>
          {task.category.charAt(0).toUpperCase() + task.category.slice(1)} · {frequencyLabel[task.frequency]}
          {task.pool_id === null && <span className="text-ocean-400/60"> · Sem piscina</span>}
        </p>
      </div>
      <span className={`text-xs font-semibold flex-shrink-0 ${dueColor}`}>
        {dueLabel}
      </span>
      {writable && (
        <>
          <EditTaskButton task={task} pool={pool} />
          <DeleteTaskButton taskId={task.id} />
          <CompleteTaskButton taskId={task.id} canComplete={canComplete} />
        </>
      )}
    </div>
  );
}
