import { useId } from "react";

export interface TaskPoolOption {
  id: string;
  name: string;
}

interface Props {
  /** Active pool, when the user can write to it; null = only personal tasks */
  pool: TaskPoolOption | null;
  defaultValue: string | null;
  className: string;
}

/** "pool_id" form field: the active pool or none (personal task, shown in every pool) */
export function TaskPoolField({ pool, defaultValue, className }: Props) {
  const id = useId();
  if (!pool) return <input type="hidden" name="pool_id" value="" />;
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-xs text-ocean-400 font-medium">Piscina</label>
      <select id={id} name="pool_id" defaultValue={defaultValue ?? ""} className={className}>
        <option value={pool.id} className="bg-ocean-900">{pool.name}</option>
        <option value="" className="bg-ocean-900">Sem piscina (aparece em todas)</option>
      </select>
    </div>
  );
}
