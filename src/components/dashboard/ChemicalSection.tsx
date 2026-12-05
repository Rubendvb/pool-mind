import Link from "next/link";
import { OverallStatusCard } from "./OverallStatusCard";
import { ParameterCard } from "@/components/ui/ParameterCard";
import { DosageCard } from "./DosageCard";
import { PlanCta } from "./PlanCta";
import { CyaEstimateCard } from "./CyaEstimateCard";
import { LsiCard } from "./LsiCard";
import {
  getActivePlan,
  getCyaApplications,
  getDosageRules,
  getLastCyaMeasurement,
  getMeasurements,
  getProductsForPool,
} from "@/lib/supabase/queries";
import {
  buildParameters,
  calcDosages,
  calcLsi,
  estimateCya,
  isIncomplete,
  overallStatus,
  resolveRanges,
  type CyaEstimate,
} from "@/lib/chemistry";
import { isLowStock } from "@/lib/erp";
import { log } from "@/lib/logger";
import type { Product, ProductDosageRule, Measurement, PoolType, TreatmentPlanWithSteps } from "@/types";

interface Props {
  poolId: string;
  poolVolume: number;
  poolName: string;
  poolType: PoolType;
  /** Organization that owns the pool: a company pool uses the company's stock */
  organizationId: string | null;
  /** false for read-only members of a shared pool */
  canWrite?: boolean;
}

export async function ChemicalSection({ poolId, poolVolume, poolName, poolType, organizationId, canWrite = true }: Props) {
  let measurements: Measurement[] = [];
  let products: Product[] = [];
  let rules: ProductDosageRule[] = [];
  let plan: TreatmentPlanWithSteps | null = null;
  let lastCya: Awaited<ReturnType<typeof getLastCyaMeasurement>> = null;
  // null = not loaded (informative only: a failure just hides the CYA estimate)
  let applications: Awaited<ReturnType<typeof getCyaApplications>> | null = null;

  try {
    [measurements, products, rules, plan, lastCya, applications] = await Promise.all([
      getMeasurements(poolId, 1),
      getProductsForPool(organizationId),
      getDosageRules(),
      getActivePlan(poolId),
      getLastCyaMeasurement(poolId),
      // Needs only the last CYA: doesn't wait for the rest of the section
      poolVolume > 0
        ? getLastCyaMeasurement(poolId)
            .then((cya) => getCyaApplications(poolId, cya?.measured_at ?? null))
            .catch((err) => {
              log({ level: "warn", action: "ChemicalSection.cyaEstimate", poolId, error: String(err) });
              return null;
            })
        : null,
    ]);
  } catch (err) {
    log({ level: "error", action: "ChemicalSection", poolId, error: String(err) });
    return (
      <div className="glass p-4 flex items-center gap-2 border border-status-danger/30 rounded-xl">
        <span className="text-base flex-shrink-0">⚠️</span>
        <p className="text-sm text-status-danger">
          Erro ao carregar dados químicos. Recarregue a página para tentar novamente.
        </p>
      </div>
    );
  }

  const latest = measurements[0] ?? null;
  const params = latest ? buildParameters(latest, { poolType }) : [];
  const status = latest ? overallStatus(params) : ("unknown" as const);
  const dosages = latest && poolVolume > 0 ? calcDosages(latest, poolVolume, products, rules, { poolType }) : [];
  // Informative only — never feeds a dose
  const lsi = latest ? calcLsi(latest) : null;
  const lowStock = products.filter((p) => p.is_active && isLowStock(p));

  // Informative only — never used in the dosage math
  let cyaEstimate: CyaEstimate | null = null;
  if (applications) {
    try {
      cyaEstimate = estimateCya({ lastCya, applications, volumeLiters: poolVolume });
    } catch (err) {
      log({ level: "warn", action: "ChemicalSection.cyaEstimate", poolId, error: String(err) });
    }
  }
  const cyaRanges = resolveRanges({ poolType, cya: lastCya?.value }).cya;

  return (
    <>
      {poolVolume <= 0 && (
        <div className="glass p-3 flex items-center gap-2 border border-status-warning/30 rounded-xl">
          <span className="text-sm">⚠️</span>
          <p className="text-xs text-status-warning">
            Volume da piscina não configurado. As dosagens não serão calculadas.
          </p>
        </div>
      )}

      {lowStock.length > 0 && (
        <Link
          href={lowStock[0].organization_id ? "/pro/estoque" : "/produtos"}
          className="glass border border-status-warning/30 rounded-2xl px-4 py-3 flex items-start gap-3 hover:border-status-warning/60 transition-colors"
        >
          <span className="text-base flex-shrink-0 mt-0.5">⚠️</span>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-status-warning">Estoque baixo</p>
            <p className="text-xs text-ocean-300 mt-0.5 leading-relaxed">
              {lowStock.map((p) => p.name).join(", ")} —{" "}
              {lowStock.length === 1 ? "repor em breve" : "repor em breve"}.
            </p>
          </div>
        </Link>
      )}

      <OverallStatusCard
        status={status}
        poolName={poolName}
        lastMeasurementDate={latest?.measured_at ?? null}
        incomplete={isIncomplete(params)}
      />
      {cyaEstimate && (
        <CyaEstimateCard estimate={cyaEstimate} warnMax={cyaRanges.warnMax} max={cyaRanges.max} />
      )}
      {latest && (
        <>
          <section>
            <h2 className="text-xs font-semibold text-ocean-400 uppercase tracking-wider mb-2">
              Parâmetros Químicos
            </h2>
            <div className="grid grid-cols-2 gap-3">
              {params.map((p) => (
                <ParameterCard key={p.key} param={p} />
              ))}
            </div>
          </section>
          {lsi && <LsiCard result={lsi} poolType={poolType} />}
          <section>
            <h2 className="text-xs font-semibold text-ocean-400 uppercase tracking-wider mb-2">
              Recomendações
            </h2>
            <div className="flex flex-col gap-3">
              <DosageCard
                dosages={dosages}
                products={products}
                measurementId={latest?.id ?? null}
                planActive={plan !== null}
                canWrite={canWrite}
              />
              <PlanCta poolId={poolId} plan={plan} dosages={dosages} canWrite={canWrite} />
            </div>
          </section>
        </>
      )}
    </>
  );
}
