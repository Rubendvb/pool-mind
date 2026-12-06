import Link from "next/link";
import { redirect } from "next/navigation";
import { Header } from "@/components/layout/Header";
import { PlanStepper } from "@/components/treatment/PlanStepper";
import { CancelPlanButton, CreatePlanButton, RegeneratePlanButton } from "@/components/treatment/PlanButtons";
import {
  forActivePool,
  getActivePlan,
  getCarryOverSteps,
  getMeasurements,
  getPlanHistory,
  getPool,
  getPoolAccess,
  getVisibleProducts,
} from "@/lib/supabase/queries";
import { canWrite } from "@/lib/sharing";
import { SharedPoolNotice } from "@/components/pools/SharedPoolNotice";
import { stepStates } from "@/lib/treatment/plan";
import { formatDateTimeBR } from "@/lib/utils/date";
import type { Product, TreatmentPlanStatus } from "@/types";

const LEGAL =
  "As recomendações são estimativas baseadas nos dados informados e não substituem as instruções do fabricante, a FDS/FISPQ do produto e a avaliação de um profissional qualificado.";

const STATUS_LABEL: Record<TreatmentPlanStatus, string> = {
  active: "Em andamento",
  completed: "✓ Concluído",
  cancelled: "✕ Cancelado",
};

export default async function PlanoPage() {
  const [pool, loaded] = await Promise.all([
    getPool(),
    forActivePool((id) =>
      Promise.all([
        getActivePlan(id),
        getMeasurements(id, 1),
        getPlanHistory(id),
        // Looked up by id: a step may use the company's stock or the user's own
        getVisibleProducts(),
        getPoolAccess(id),
      ])
    ),
  ]);
  if (!pool || !loaded) redirect("/");

  const [plan, measurements, history, products, access] = loaded;
  const writable = canWrite(access);
  const latest = measurements[0] ?? null;
  const serverNow = new Date().toISOString();
  const carryOver = plan ? await getCarryOverSteps(pool.id, serverNow) : [];

  // Offer to recalculate only once the current step is out of its interval: a reading
  // taken during recirculation is not a valid basis for new doses. A step whose dose
  // was projected shows its own "Atualizar plano" action.
  const states = plan ? stepStates(plan.steps, new Date(serverNow), latest?.measured_at ?? null, carryOver) : null;
  const currentState = plan
    ? [...(states?.values() ?? [])].find((s) => s.kind !== "done" && s.kind !== "skipped" && s.kind !== "locked")
    : undefined;
  const newerMeasurement =
    plan &&
    latest &&
    latest.id !== plan.measurement_id &&
    currentState?.kind !== "waiting" &&
    currentState?.kind !== "needs_update";

  return (
    <main className="pb-24 max-w-lg mx-auto w-full">
      <Header
        title="Plano de tratamento"
        subtitle={pool.name}
        action={
          <Link href="/" className="glass px-4 py-2 text-sm font-semibold text-ocean-300 hover:text-white rounded-xl">
            Início
          </Link>
        }
      />
      <div className="px-4 flex flex-col gap-4">
        <SharedPoolNotice access={access} />
        {plan ? (
          <>
            <div className="glass p-4 flex flex-col gap-1">
              <p className="text-xs text-ocean-400">
                Gerado em {formatDateTimeBR(plan.created_at)} · motor {plan.engine_version} · faixas {plan.ranges_version}
              </p>
              <p className="text-[11px] text-ocean-400/80 leading-snug">
                Siga as etapas na ordem, um produto por vez, sem misturar. Cada etapa só é liberada depois do intervalo
                de recirculação da anterior.
              </p>
            </div>

            {newerMeasurement && writable && (
              <div className="glass border border-status-warning/30 p-4 flex flex-col gap-2">
                <p className="text-sm font-semibold text-status-warning">🧪 Nova medição registrada</p>
                <p className="text-xs text-ocean-300">
                  Há uma medição mais recente ({formatDateTimeBR(latest!.measured_at)}) do que a usada neste plano. Atualize o
                  plano para recalcular as doses com os valores atuais.
                </p>
                <RegeneratePlanButton planId={plan.id} />
              </div>
            )}

            <PlanStepper
              planId={plan.id}
              steps={plan.steps}
              carryOver={carryOver}
              products={products as Product[]}
              lastMeasurementAt={latest?.measured_at ?? null}
              serverNow={serverNow}
              readOnly={!writable}
            />

            <div className="flex justify-between items-center">
              <Link href="/diagnostico" className="text-xs text-ocean-400 underline">
                Problema na água? Diagnóstico
              </Link>
              {writable && <CancelPlanButton planId={plan.id} />}
            </div>
          </>
        ) : (
          <div className="glass p-6 flex flex-col items-center gap-3 text-center">
            <span className="text-3xl">📋</span>
            <p className="text-sm text-ocean-300">Nenhum plano em andamento.</p>
            {latest ? (
              <>
                <p className="text-xs text-ocean-400">
                  O plano usa a última medição ({formatDateTimeBR(latest.measured_at)}) e organiza as correções em etapas.
                </p>
                {writable && <CreatePlanButton poolId={pool.id} />}
              </>
            ) : (
              <Link href="/medicoes" className="text-xs text-ocean-400 underline">
                Registre uma medição para gerar um plano
              </Link>
            )}
          </div>
        )}

        {history.length > 0 && (
          <section>
            <h2 className="text-xs font-semibold text-ocean-400 uppercase tracking-wider mb-2">Planos anteriores</h2>
            <ul className="glass divide-y divide-white/5">
              {history.map((h) => (
                <li key={h.id} className="px-4 py-2.5 flex justify-between text-xs">
                  <span className="text-ocean-300">{formatDateTimeBR(h.created_at)}</span>
                  <span className={h.status === "completed" ? "text-status-ok" : "text-ocean-400"}>
                    {STATUS_LABEL[h.status]}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <p className="text-[11px] text-ocean-400/70 leading-snug">{LEGAL}</p>
      </div>
    </main>
  );
}
