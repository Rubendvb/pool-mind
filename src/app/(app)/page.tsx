import { Suspense } from "react";
import { Header } from "@/components/layout/Header";
import { CreatePoolForm } from "@/components/dashboard/CreatePoolForm";
import { ChemicalSection } from "@/components/dashboard/ChemicalSection";
import { TasksPreview } from "@/components/dashboard/TasksPreview";
import { WeatherCard, WeatherSetup } from "@/components/dashboard/WeatherCard";
import { VolumeEditor } from "@/components/dashboard/VolumeEditor";
import { NewMeasurementButton } from "@/components/measurements/NewMeasurementButton";
import { Skeleton } from "@/components/ui/Skeleton";
import Link from "next/link";
import {
  getActivePlan,
  getBusinessOrgs,
  getCyaInputs,
  getDosageRules,
  getMeasurements,
  getPool,
  getPoolAccess,
  getPoolAccessMap,
  getPools,
  getTasks,
  getVisibleProducts,
  preloadActivePool,
} from "@/lib/supabase/queries";
import { canManage, canWrite } from "@/lib/sharing";
import { ActivePoolSwitcher } from "@/components/pools/ActivePoolSwitcher";
import { SharedPoolNotice } from "@/components/pools/SharedPoolNotice";

export default async function DashboardPage() {
  // The reads of ChemicalSection and TasksPreview start now, not after the page's
  // own reads: they are cache()d, so the sections reuse these requests
  preloadActivePool((id) =>
    Promise.all([
      getMeasurements(id, 1),
      getActivePlan(id),
      getCyaInputs(id),
      getTasks(id),
    ])
  );
  Promise.all([getVisibleProducts(), getDosageRules()]).catch(() => {});

  // The access map doesn't depend on the pool: loaded here, reused by getPoolAccess
  const [pool, pools, companies] = await Promise.all([
    getPool(),
    getPools(),
    getBusinessOrgs(),
    getPoolAccessMap(),
  ]);

  if (!pool) {
    return (
      <main className="pb-24 max-w-lg mx-auto w-full">
        <Header title="Pool Mind" subtitle="Bem-vindo!" action={<span className="text-2xl">🌊</span>} />
        <CreatePoolForm />
      </main>
    );
  }

  const access = await getPoolAccess(pool.id);
  const writable = canWrite(access);

  return (
    <main className="pb-24 max-w-lg mx-auto w-full">
      <Header
        title="Pool Mind"
        subtitle={<ActivePoolSwitcher pools={pools} activeId={pool.id} />}
        action={
          writable ? (
            <NewMeasurementButton poolId={pool.id} poolVolume={pool.volume} canEditVolume={canManage(access)} />
          ) : undefined
        }
      />
      <div className="px-4 flex flex-col gap-4">
        <SharedPoolNotice access={access} />
        {companies.length > 0 && (
          <Link href="/pro" className="glass p-3 flex items-center justify-between text-sm hover:bg-white/5 transition-colors">
            <span className="text-white"><span aria-hidden>🧰 </span>Atendimentos de hoje · {companies[0].name}</span>
            <span className="text-ocean-400" aria-hidden>›</span>
          </Link>
        )}
        {canManage(access) && <VolumeEditor poolId={pool.id} volume={pool.volume} />}
        {pool.latitude != null && pool.longitude != null ? (
          <Suspense fallback={<Skeleton className="h-28" />}>
            <WeatherCard
              poolId={pool.id}
              canEdit={canManage(access)}
              latitude={pool.latitude}
              longitude={pool.longitude}
              label={pool.location_label ?? "sua região"}
            />
          </Suspense>
        ) : (
          canManage(access) && <WeatherSetup poolId={pool.id} available={pool.latitude !== undefined} />
        )}
        {/* Measurements e Tasks carregam em paralelo via Suspense */}
        <Suspense fallback={<><Skeleton className="h-20" /><div className="grid grid-cols-2 gap-3"><Skeleton className="h-28" /><Skeleton className="h-28" /><Skeleton className="h-28" /><Skeleton className="h-28" /></div><Skeleton className="h-24" /></>}>
          <ChemicalSection poolId={pool.id} poolVolume={pool.volume} poolName={pool.name} poolType={pool.type} organizationId={pool.organization_id ?? null} canWrite={writable} />
        </Suspense>
        <Suspense fallback={<Skeleton className="h-36" />}>
          <TasksPreview poolId={pool.id} pool={writable ? { id: pool.id, name: pool.name } : null} />
        </Suspense>
      </div>
    </main>
  );
}
