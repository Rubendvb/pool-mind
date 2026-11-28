"use client";
import { useTransition } from "react";
import { setActivePool } from "@/app/(app)/piscinas/actions";
import { useToast } from "@/components/ui/Toast";

export function SetActivePoolButton({ poolId, poolName }: { poolId: string; poolName: string }) {
  const [pending, startTransition] = useTransition();
  const { toast } = useToast();
  return (
    <button
      type="button"
      disabled={pending}
      aria-busy={pending}
      onClick={() =>
        startTransition(async () => {
          const result = await setActivePool(poolId);
          toast(result?.error ?? `${poolName} agora é a piscina ativa`, result?.error ? "error" : "success");
        })
      }
      className="text-xs px-2.5 py-1 rounded-lg bg-ocean-700/50 hover:bg-ocean-600/70 text-ocean-300 hover:text-white transition-colors disabled:opacity-50"
    >
      Usar esta
    </button>
  );
}
