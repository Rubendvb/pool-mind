import { notFound } from "next/navigation";
import Link from "next/link";
import { Header } from "@/components/layout/Header";
import { FiltrationCalculator } from "@/components/equipment/FiltrationCalculator";
import { getEquipment, getEquipmentLogs, getPools } from "@/lib/supabase/queries";
import { EQUIPMENT_REFS_SOURCE, EQUIPMENT_REFS_VERSION, pumpHours } from "@/lib/equipment";
import { getTodayBrazil } from "@/lib/utils/date";

const fmt = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 1 });

export default async function FiltracaoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // Starts with the id from the URL, together with the pool (404 when it isn't visible)
  const pumpsOf = (equipment: Awaited<ReturnType<typeof getEquipment>>) => equipment.filter((e) => e.kind === "pump");
  const [pools, equipment, logs] = await Promise.all([
    getPools(),
    getEquipment(id),
    getEquipment(id).then((eq) => getEquipmentLogs(pumpsOf(eq).map((p) => p.id))),
  ]);
  const pool = pools.find((p) => p.id === id);
  if (!pool) notFound();

  const pumps = pumpsOf(equipment);
  const filters = equipment.filter((e) => e.kind === "filter");
  const today = getTodayBrazil();

  return (
    <main className="pb-24 max-w-lg mx-auto w-full">
      <Header
        title="Filtração"
        subtitle={<Link href={`/piscinas/${pool.id}`} className="hover:underline">← {pool.name}</Link>}
      />
      <div className="px-4 flex flex-col gap-4">
        {pumps.length === 0 && filters.length === 0 && (
          <div className="glass p-4 flex flex-col gap-1 text-center">
            <p className="text-sm text-ocean-300">Sem bomba ou filtro cadastrados.</p>
            <p className="text-xs text-ocean-400">
              Digite as vazões abaixo ou{" "}
              <Link href={`/piscinas/${pool.id}/equipamentos`} className="underline">cadastre os equipamentos</Link>{" "}
              para preencher automaticamente.
            </p>
          </div>
        )}

        <FiltrationCalculator
          volumeLiters={pool.volume}
          pumps={pumps.map((p) => ({ id: p.id, name: p.name, flow: p.nominal_flow_m3h !== null ? Number(p.nominal_flow_m3h) : null }))}
          filters={filters.map((f) => ({ id: f.id, name: f.name, flow: f.filter_max_flow_m3h !== null ? Number(f.filter_max_flow_m3h) : null }))}
        />

        {pumps.length > 0 && (
          <section>
            <h2 className="text-xs font-semibold text-ocean-400 uppercase tracking-wider mb-2">Horas de bomba</h2>
            <ul className="glass divide-y divide-white/5">
              {pumps.map((p) => {
                const h = pumpHours(Number(p.hour_meter_offset), logs.runtime.filter((l) => l.equipment_id === p.id), today, {
                  loggedTotal: logs.runtimeTotals ? (logs.runtimeTotals[p.id] ?? 0) : null,
                });
                return (
                  <li key={p.id} className="px-4 py-3 flex justify-between items-center text-sm">
                    <span className="text-ocean-200">{p.name}</span>
                    <span className="text-right">
                      <span className="text-white font-semibold">{fmt(h.totalHours)} h</span>
                      <span className="block text-[11px] text-ocean-400">
                        {h.recentAverage !== null ? `média ${fmt(h.recentAverage)} h/dia (7 dias)` : "sem registros recentes"}
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
            <p className="text-[11px] text-ocean-400/80 mt-1">
              Registre as horas diárias em <Link href={`/piscinas/${pool.id}/equipamentos`} className="underline">Equipamentos</Link>.
            </p>
          </section>
        )}

        <p className="text-[11px] text-ocean-400/70 leading-snug">
          Meta de voltas por dia: valor de referência ({EQUIPMENT_REFS_VERSION}). {EQUIPMENT_REFS_SOURCE}. Em períodos de calor,
          uso intenso ou água com problema, filtre por mais tempo.
        </p>
      </div>
    </main>
  );
}
