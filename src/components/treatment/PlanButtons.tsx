"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  cancelTreatmentPlan,
  createTreatmentPlan,
  regenerateTreatmentPlan,
} from "@/app/(app)/plano/actions";
import { useToast } from "@/components/ui/Toast";

const primary =
  "bg-ocean-700 hover:bg-ocean-600 disabled:opacity-50 text-white font-semibold text-sm py-2.5 px-4 rounded-xl transition-colors";
const secondary =
  "glass px-4 py-2.5 text-sm font-semibold text-ocean-300 hover:text-white disabled:opacity-50 rounded-xl transition-colors";

export function CreatePlanButton({ poolId, label = "Iniciar plano de tratamento" }: { poolId: string; label?: string }) {
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  function handleClick() {
    setError(null);
    startTransition(async () => {
      const result = await createTreatmentPlan(poolId);
      if (result && "error" in result) setError(result.error ?? "Erro ao criar o plano");
      else router.push("/plano");
    });
  }

  return (
    <div className="flex flex-col gap-1">
      <button onClick={handleClick} disabled={isPending} aria-busy={isPending} className={primary}>
        {isPending ? "Gerando plano..." : `📋 ${label}`}
      </button>
      {error && (
        <p role="alert" className="text-xs text-status-danger">
          {error}
        </p>
      )}
    </div>
  );
}

export function RegeneratePlanButton({ planId }: { planId: string }) {
  const [isPending, startTransition] = useTransition();
  const { toast } = useToast();

  function handleClick() {
    startTransition(async () => {
      const result = await regenerateTreatmentPlan(planId);
      if (result && "error" in result && result.error) toast(result.error, "error");
      else toast("Plano atualizado com a nova medição");
    });
  }

  return (
    <button onClick={handleClick} disabled={isPending} aria-busy={isPending} className={primary}>
      {isPending ? "Atualizando..." : "Atualizar plano"}
    </button>
  );
}

/** Two-step confirmation inline (no browser dialog) */
export function CancelPlanButton({ planId }: { planId: string }) {
  const [confirming, setConfirming] = useState(false);
  const [isPending, startTransition] = useTransition();
  const { toast } = useToast();

  function handleCancel() {
    startTransition(async () => {
      const result = await cancelTreatmentPlan(planId);
      if (result?.error) toast(result.error, "error");
      else toast("Plano cancelado");
      setConfirming(false);
    });
  }

  if (!confirming) {
    return (
      <button onClick={() => setConfirming(true)} className="text-xs text-ocean-400 underline">
        Cancelar plano
      </button>
    );
  }

  return (
    <div className="flex items-center gap-2">
      <span className="text-xs text-ocean-300">Cancelar este plano?</span>
      <button onClick={handleCancel} disabled={isPending} className={`${secondary} !py-1.5 !px-3 text-xs`}>
        {isPending ? "..." : "Sim, cancelar"}
      </button>
      <button onClick={() => setConfirming(false)} className="text-xs text-ocean-400 underline">
        Não
      </button>
    </div>
  );
}
