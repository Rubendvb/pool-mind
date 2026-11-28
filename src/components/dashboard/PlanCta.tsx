import Link from "next/link";
import type { DosageRecommendation, TreatmentPlanWithSteps } from "@/types";
import { CreatePlanButton } from "@/components/treatment/PlanButtons";

interface Props {
  poolId: string;
  plan: TreatmentPlanWithSteps | null;
  dosages: DosageRecommendation[];
  /** Read-only members of a shared pool can't create plans */
  canWrite?: boolean;
}

/** Entry point to the treatment plan + diagnosis from the dashboard */
export function PlanCta({ poolId, plan, dosages, canWrite = true }: Props) {
  const current = plan?.steps.find((s) => s.status === "pending");

  return (
    <div className="flex flex-col gap-2">
      {plan ? (
        <Link
          href="/plano"
          className="glass border border-ocean-500/40 rounded-2xl px-4 py-3 flex items-center justify-between gap-3 hover:border-ocean-400 transition-colors"
        >
          <div className="min-w-0">
            <p className="text-xs font-semibold text-ocean-200">📋 Plano em andamento</p>
            <p className="text-xs text-ocean-400 truncate">
              {current
                ? `Etapa ${current.position} de ${plan.steps.length}: ${current.product_name}`
                : "Todas as etapas feitas"}
            </p>
          </div>
          <span className="text-ocean-300 text-sm" aria-hidden>
            →
          </span>
        </Link>
      ) : (
        dosages.length > 0 && canWrite && <CreatePlanButton poolId={poolId} />
      )}
      <Link href="/diagnostico" className="text-xs text-ocean-400 underline self-center">
        Problema na água? Faça o diagnóstico
      </Link>
    </div>
  );
}
