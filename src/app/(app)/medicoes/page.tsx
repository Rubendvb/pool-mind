import { Suspense } from "react";
import Link from "next/link";
import { Header } from "@/components/layout/Header";
import { MeasurementPhoto } from "@/components/measurements/MeasurementPhoto";
import { Skeleton } from "@/components/ui/Skeleton";
import { ParameterCard } from "@/components/ui/ParameterCard";
import { StatusDot } from "@/components/ui/StatusBadge";
import { NewMeasurementButton } from "@/components/measurements/NewMeasurementButton";
import { DeleteMeasurementButton } from "@/components/measurements/DeleteMeasurementButton";
import { EditMeasurementButton } from "@/components/measurements/EditMeasurementButton";
import { forActivePool, getMyOrganizations, getPool, getPoolAccess, getPoolAccessMap, getPools, getMeasurements, getPhotoUrls } from "@/lib/supabase/queries";
import { canManage, canWrite } from "@/lib/sharing";
import { SharedPoolNotice } from "@/components/pools/SharedPoolNotice";
import { ActivePoolSwitcher } from "@/components/pools/ActivePoolSwitcher";
import { buildParameters, overallStatus } from "@/lib/chemistry";

const PAGE_SIZE = 10;
const MAX_LIMIT = 50;

export default async function MedicoesPage({
  searchParams,
}: {
  searchParams: Promise<{ limit?: string }>;
}) {
  const { limit: limitParam } = await searchParams;
  const limit = Math.min(Math.max(Number(limitParam) || PAGE_SIZE, PAGE_SIZE), MAX_LIMIT);

  // Fetch one extra to know if more pages exist, then slice to limit
  const [pool, pools, allFetched] = await Promise.all([
    getPool(),
    getPools(),
    forActivePool((id) => getMeasurements(id, limit + 1)).then((m) => m ?? []),
    // Reused by getPoolAccess below and by ActivePoolSwitcher
    getPoolAccessMap(),
    getMyOrganizations(),
  ]);

  if (!pool) {
    return (
      <main className="pb-24 max-w-lg mx-auto w-full">
        <Header title="Medições" subtitle="Nenhuma piscina cadastrada" />
        <p className="px-4 text-sm text-ocean-400">Configure sua piscina no dashboard primeiro.</p>
      </main>
    );
  }

  const access = await getPoolAccess(pool.id);
  const writable = canWrite(access);

  const hasMore = allFetched.length > limit;
  const measurements = hasMore ? allFetched.slice(0, limit) : allFetched;
  // Not awaited: signing the links must not hold the page, each photo streams in
  const photoUrls = getPhotoUrls(
    measurements.map((m) => m.image_url).filter((p): p is string => !!p)
  );

  return (
    <main className="pb-24 max-w-lg mx-auto w-full">
      <Header
        title="Medições"
        subtitle={<ActivePoolSwitcher pools={pools} activeId={pool.id} />}
        action={
          writable ? (
            <NewMeasurementButton poolId={pool.id} poolVolume={pool.volume} canEditVolume={canManage(access)} />
          ) : undefined
        }
      />

      <div className="px-4 flex flex-col gap-4">
        <SharedPoolNotice access={access} />
        {measurements.length === 0 && (
          <div className="glass p-6 text-center">
            <span className="text-3xl">🧪</span>
            <p className="text-sm text-ocean-300 mt-2">Nenhuma medição ainda.</p>
            {writable && (
              <p className="text-xs text-ocean-400 mt-1">Toque em &ldquo;+ Nova&rdquo; para registrar a primeira.</p>
            )}
          </div>
        )}

        {measurements.length > 0 && (
          <p className="text-xs text-ocean-400/50 text-right">
            {measurements.length} medição{measurements.length !== 1 ? "ões" : ""} exibida{measurements.length !== 1 ? "s" : ""}
            {hasMore ? ` de ${limit + 1}+` : ""}
          </p>
        )}

        {measurements.map((m, i) => {
          const params = buildParameters(m, { poolType: pool.type });
          const status = overallStatus(params);
          const date = new Date(m.measured_at).toLocaleDateString("pt-BR", {
            day: "2-digit",
            month: "short",
            year: i === 0 ? undefined : "numeric",
            hour: "2-digit",
            minute: "2-digit",
          });

          return (
            <section key={m.id} className="flex flex-col gap-3">
              <div className="flex items-center gap-2">
                <StatusDot status={status} />
                <span className="text-sm font-semibold text-white">
                  {i === 0 ? "Última medição" : date}
                </span>
                {i === 0 && <span className="text-xs text-ocean-400">{date}</span>}
                {m.notes && (
                  <span className="text-xs text-ocean-400/70 italic truncate max-w-32">
                    {m.notes}
                  </span>
                )}
                {writable && (
                  <div className="ml-auto flex items-center gap-1">
                    <EditMeasurementButton measurement={m} />
                    <DeleteMeasurementButton measurementId={m.id} />
                  </div>
                )}
              </div>
              <div className="grid grid-cols-2 gap-3">
                {params.map((p) => (
                  <ParameterCard key={p.key} param={p} />
                ))}
              </div>
              {m.image_url && (
                <Suspense fallback={<Skeleton className="h-[4.5rem]" />}>
                  <MeasurementPhoto path={m.image_url} urls={photoUrls} date={date} />
                </Suspense>
              )}
              {i < measurements.length - 1 && (
                <div className="border-b border-white/5 mt-1" />
              )}
            </section>
          );
        })}
        {hasMore && (
          <Link
            href={`/medicoes?limit=${Math.min(limit + PAGE_SIZE, MAX_LIMIT)}`}
            className="glass w-full py-3 text-sm font-semibold text-ocean-300 hover:text-white transition-colors rounded-xl text-center block"
          >
            Carregar mais
          </Link>
        )}

        {!hasMore && measurements.length >= PAGE_SIZE && (
          <p className="text-center text-xs text-ocean-400/40 py-2">
            Todas as medições carregadas
          </p>
        )}
      </div>
    </main>
  );
}
