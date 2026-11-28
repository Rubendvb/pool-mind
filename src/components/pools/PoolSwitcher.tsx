"use client";
import Link from "next/link";
import { useTransition } from "react";
import { setActivePool } from "@/app/(app)/piscinas/actions";
import { useToast } from "@/components/ui/Toast";

interface Props {
  pools: { id: string; name: string }[];
  activeId: string;
  /** Pools shared with the user (not managed by them): marked with 👥 */
  sharedIds?: string[];
  /** Group label per pool id (optgroups when there is more than one group) */
  groupOf?: Record<string, string>;
}

/** Header subtitle: the active pool, switchable when the user has more than one. */
export function PoolSwitcher({ pools, activeId, sharedIds = [], groupOf = {} }: Props) {
  const label = (p: { id: string; name: string }) => (sharedIds.includes(p.id) ? `${p.name} 👥` : p.name);
  const [pending, startTransition] = useTransition();
  const { toast } = useToast();
  const active = pools.find((p) => p.id === activeId);
  const groups: [string, typeof pools][] = [];
  for (const p of pools) {
    const g = groupOf[p.id] ?? "";
    const entry = groups.find(([name]) => name === g);
    if (entry) entry[1].push(p);
    else groups.push([g, [p]]);
  }

  if (pools.length <= 1) {
    return (
      <Link href="/piscinas" className="text-sm text-ocean-400 hover:text-ocean-300 underline-offset-2 hover:underline">
        {active ? label(active) : "Minha piscina"}
      </Link>
    );
  }

  return (
    <span className="inline-flex items-center gap-2">
      <label htmlFor="pool-switcher" className="sr-only">
        Piscina ativa
      </label>
      <select
        id="pool-switcher"
        value={activeId}
        disabled={pending}
        aria-busy={pending}
        onChange={(e) => {
          const id = e.target.value;
          startTransition(async () => {
            const result = await setActivePool(id);
            if (result?.error) toast(result.error, "error");
          });
        }}
        className="text-sm text-ocean-300 bg-transparent outline-none focus:ring-1 focus:ring-ocean-500 rounded-md pr-1 disabled:opacity-50"
      >
        {groups.length > 1
          ? groups.map(([group, list]) => (
              <optgroup key={group} label={group} style={{ background: "#03045e" }}>
                {list.map((p) => (
                  <option key={p.id} value={p.id} style={{ background: "#03045e" }}>
                    {label(p)}
                  </option>
                ))}
              </optgroup>
            ))
          : pools.map((p) => (
              <option key={p.id} value={p.id} style={{ background: "#03045e" }}>
                {label(p)}
              </option>
            ))}
      </select>
      <Link href="/piscinas" className="text-xs text-ocean-400/70 hover:text-ocean-300" aria-label="Gerenciar piscinas">
        ⚙︎
      </Link>
    </span>
  );
}
