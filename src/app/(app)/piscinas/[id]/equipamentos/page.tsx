import { notFound } from "next/navigation";
import Link from "next/link";
import { Header } from "@/components/layout/Header";
import { EquipmentCard } from "@/components/equipment/EquipmentCard";
import { EquipmentFormButton } from "@/components/equipment/EquipmentFormButton";
import { getEquipment, getEquipmentLogs, getPoolAccess, getPools } from "@/lib/supabase/queries";
import { canWrite } from "@/lib/sharing";
import { SharedPoolNotice } from "@/components/pools/SharedPoolNotice";
import { EQUIPMENT_REFS_SOURCE, EQUIPMENT_REFS_VERSION } from "@/lib/equipment";
import { getTodayBrazil } from "@/lib/utils/date";

export default async function EquipamentosPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // RLS: getPools only returns pools the user can read (own or shared)
  // Everything starts with the id from the URL, together: for a pool the user can't
  // see, RLS returns nothing and the page is a 404 anyway
  const [pools, equipment, logs, access] = await Promise.all([
    getPools(),
    getEquipment(id),
    getEquipment(id).then((eq) => getEquipmentLogs(eq.map((e) => e.id))),
    getPoolAccess(id),
  ]);
  const pool = pools.find((p) => p.id === id);
  if (!pool) notFound();

  const today = getTodayBrazil();
  const writable = canWrite(access);

  return (
    <main className="pb-24 max-w-lg mx-auto w-full">
      <Header
        title="Equipamentos"
        subtitle={<Link href={`/piscinas/${pool.id}`} className="hover:underline">← {pool.name}</Link>}
        action={writable ? <EquipmentFormButton poolId={pool.id} /> : undefined}
      />
      <div className="px-4 flex flex-col gap-4">
        <SharedPoolNotice access={access} />
        {equipment.length === 0 ? (
          <div className="glass p-6 flex flex-col items-center gap-3 text-center">
            <span className="text-3xl" aria-hidden>⚙️</span>
            <p className="text-sm text-ocean-300">Nenhum equipamento cadastrado.</p>
            <p className="text-xs text-ocean-400">
              Cadastre a bomba e o filtro para calcular o tempo de filtração, acompanhar a pressão e saber quando retrolavar.
            </p>
            {writable && <EquipmentFormButton poolId={pool.id} label="Cadastrar equipamento" />}
          </div>
        ) : (
          equipment.map((e) => <EquipmentCard key={e.id} equipment={e} logs={logs} today={today} poolName={pool.name} canWrite={writable} />)
        )}

        <div className="flex justify-between text-xs">
          <Link href={`/piscinas/${pool.id}/filtracao`} className="text-ocean-400 underline">
            Calculadora de filtração
          </Link>
          <Link href={`/piscinas/${pool.id}/valvula`} className="text-ocean-400 underline">
            Válvula seletora
          </Link>
        </div>
        <p className="text-[11px] text-ocean-400/70 leading-snug">
          Alertas de pressão usam valores de referência ({EQUIPMENT_REFS_VERSION}): {EQUIPMENT_REFS_SOURCE}.
        </p>
      </div>
    </main>
  );
}
