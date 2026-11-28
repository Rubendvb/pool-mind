import { notFound } from "next/navigation";
import Link from "next/link";
import { Header } from "@/components/layout/Header";
import { PoolForm } from "@/components/pools/PoolForm";
import { DeletePoolButton } from "@/components/pools/DeletePoolButton";
import { getEquipment, getEquipmentLogs, getPools } from "@/lib/supabase/queries";
import { FILTER_CLEANING_KINDS, pressureStatus } from "@/lib/equipment";

export default async function PiscinaDetalhesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // RLS: getPools only returns the user's pools, so a foreign id is simply not found
  const pool = (await getPools()).find((p) => p.id === id);
  if (!pool) notFound();

  const equipment = await getEquipment(pool.id);
  const filters = equipment.filter((e) => e.kind === "filter");
  const logs = await getEquipmentLogs(filters.map((f) => f.id));
  const filtersToClean = filters.filter((f) => {
    const latest = logs.pressure.find((l) => l.equipment_id === f.id);
    const cleaning = logs.maintenance.find(
      (l) => l.equipment_id === f.id && (FILTER_CLEANING_KINDS as readonly string[]).includes(l.kind)
    );
    const baseline = f.clean_pressure_kgf !== null ? Number(f.clean_pressure_kgf) : null;
    return (
      pressureStatus(latest ? Number(latest.pressure_kgf) : null, baseline, {
        latestAt: latest?.measured_at ?? null,
        lastCleaningAt: cleaning?.performed_at ?? null,
      }).kind === "backwash"
    );
  });

  const links = [
    {
      href: `/piscinas/${pool.id}/equipamentos`,
      icon: "⚙️",
      title: "Equipamentos",
      text: equipment.length ? `${equipment.length} cadastrado(s)` : "Bomba, filtro, válvula…",
    },
    { href: `/piscinas/${pool.id}/filtracao`, icon: "⏱️", title: "Filtração", text: "Tempo de filtração e horas de bomba" },
    { href: `/piscinas/${pool.id}/valvula`, icon: "🔀", title: "Válvula seletora", text: "Para que serve cada posição" },
  ];

  return (
    <main className="pb-24 max-w-lg mx-auto w-full">
      <Header
        title={pool.name}
        subtitle={<Link href="/piscinas" className="hover:underline">← Minhas piscinas</Link>}
      />
      <div className="px-4 flex flex-col gap-4">
        {filtersToClean.length > 0 && (
          <Link
            href={`/piscinas/${pool.id}/equipamentos`}
            role="status"
            className="glass border border-status-danger/30 p-3 text-sm text-status-danger font-semibold"
          >
            <span aria-hidden>⚠ </span>
            Pressão alta em {filtersToClean.map((f) => f.name).join(", ")}: hora de retrolavar/limpar.
          </Link>
        )}

        <nav aria-label="Hidráulica" className="grid grid-cols-3 gap-2">
          {links.map((l) => (
            <Link key={l.href} href={l.href} className="glass p-3 flex flex-col gap-1 hover:bg-white/10 transition-colors rounded-2xl">
              <span aria-hidden className="text-xl">{l.icon}</span>
              <span className="text-sm font-semibold text-white leading-tight">{l.title}</span>
              <span className="text-[11px] text-ocean-400 leading-snug">{l.text}</span>
            </Link>
          ))}
        </nav>

        <div className="glass-strong p-5">
          <PoolForm pool={pool} />
        </div>
        <DeletePoolButton poolId={pool.id} poolName={pool.name} />
      </div>
    </main>
  );
}
