import Link from "next/link";
import { redirect } from "next/navigation";
import { Header } from "@/components/layout/Header";
import { DiagnosisWizard } from "@/components/diagnosis/DiagnosisWizard";
import { forActivePool, getActivePlan, getMeasurements, getPool } from "@/lib/supabase/queries";
import type { Measurement } from "@/types";

export default async function DiagnosticoPage() {
  const [pool, loaded] = await Promise.all([
    getPool(),
    forActivePool((id) => Promise.all([getMeasurements(id, 1), getActivePlan(id)])),
  ]);
  if (!pool || !loaded) redirect("/");

  const [measurements, plan] = loaded;
  const hasPendingChlorineStep =
    plan?.steps.some((s) => s.effect === "chlorine" && s.status === "pending") ?? false;

  return (
    <main className="pb-24 max-w-lg mx-auto w-full">
      <Header
        title="Diagnóstico"
        subtitle={pool.name}
        action={
          <Link href="/" className="glass px-4 py-2 text-sm font-semibold text-ocean-300 hover:text-white rounded-xl">
            Início
          </Link>
        }
      />
      <div className="px-4 flex flex-col gap-4">
        <DiagnosisWizard
          measurement={(measurements[0] as Measurement | undefined) ?? null}
          poolType={pool.type}
          poolId={pool.id}
          hasActivePlan={!!plan}
          hasPendingChlorineStep={hasPendingChlorineStep}
          serverNow={new Date().toISOString()}
        />
        <p className="text-[11px] text-ocean-400/70 leading-snug">
          O diagnóstico segue regras fixas a partir dos seus dados e respostas: indica causas prováveis, não substitui a
          avaliação de um profissional. As doses são sempre calculadas pelo plano de tratamento.
        </p>
      </div>
    </main>
  );
}
