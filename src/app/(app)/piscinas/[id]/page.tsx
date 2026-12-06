import { notFound } from "next/navigation";
import Link from "next/link";
import { Header } from "@/components/layout/Header";
import { PoolLocationForm } from "@/components/pools/PoolLocationForm";
import { PoolForm } from "@/components/pools/PoolForm";
import { DeletePoolButton } from "@/components/pools/DeletePoolButton";
import { getEquipment, getEquipmentLogs, getPoolAccess, getPools, getPoolVisits } from "@/lib/supabase/queries";
import { VisitStatusBadge } from "@/components/pro/VisitStatusBadge";
import { dayKey, formatDayLabel, formatTimeBR } from "@/lib/fieldService";
import { canManage } from "@/lib/sharing";
import { SharedPoolNotice } from "@/components/pools/SharedPoolNotice";
import { LeavePoolButton } from "@/components/sharing/MemberActions";
import { FILTER_CLEANING_KINDS, pressureStatus } from "@/lib/equipment";

export default async function PiscinaDetalhesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // RLS: getPools only returns pools the user can read (own or shared)
  // Everything starts with the id from the URL, together: for a pool the user can't
  // see, RLS returns nothing and the page is a 404 anyway
  const filtersOf = (equipment: Awaited<ReturnType<typeof getEquipment>>) => equipment.filter((e) => e.kind === "filter");
  const [pools, equipment, access, visits, logs] = await Promise.all([
    getPools(),
    getEquipment(id),
    getPoolAccess(id),
    // Visits exist only for company pools (Fase 13); the customer sees them through a read share
    getPoolVisits(id, 5),
    getEquipment(id).then((eq) => getEquipmentLogs(filtersOf(eq).map((f) => f.id))),
  ]);
  const pool = pools.find((p) => p.id === id);
  if (!pool) notFound();

  const manager = canManage(access);
  const filters = filtersOf(equipment);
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
    {
      href: `/piscinas/${pool.id}/compartilhar`,
      icon: "👥",
      title: manager ? "Compartilhar" : "Pessoas",
      text: manager ? "Convide família ou quem cuida da piscina" : "Quem tem acesso",
    },
  ];

  return (
    <main className="pb-24 max-w-lg mx-auto w-full">
      <Header
        title={pool.name}
        subtitle={<Link href="/piscinas" className="hover:underline">← Minhas piscinas</Link>}
      />
      <div className="px-4 flex flex-col gap-4">
        <SharedPoolNotice access={access} />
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

        <nav aria-label="Seções da piscina" className="grid grid-cols-2 gap-2">
          {links.map((l) => (
            <Link key={l.href} href={l.href} className="glass p-3 flex flex-col gap-1 hover:bg-white/10 transition-colors rounded-2xl">
              <span aria-hidden className="text-xl">{l.icon}</span>
              <span className="text-sm font-semibold text-white leading-tight">{l.title}</span>
              <span className="text-[11px] text-ocean-400 leading-snug">{l.text}</span>
            </Link>
          ))}
        </nav>

        {visits.length > 0 && (
          <section className="glass p-4 flex flex-col gap-2" aria-labelledby="pool-visits-title">
            <h2 id="pool-visits-title" className="text-sm font-semibold text-white">Atendimentos recentes</h2>
            <ul className="flex flex-col divide-y divide-white/5">
              {visits.map((v) => (
                <li key={v.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                  <Link href={`/pro/atendimentos/${v.id}`} className="text-ocean-200 hover:underline">
                    {formatDayLabel(dayKey(v.scheduled_for))}, {formatTimeBR(v.scheduled_for)}
                  </Link>
                  <VisitStatusBadge status={v.status} />
                </li>
              ))}
            </ul>
          </section>
        )}

        {manager ? (
          <>
            <div className="glass-strong p-5">
              <PoolForm pool={pool} />
            </div>
            <PoolLocationForm poolId={pool.id} current={pool.location_label ?? null} />
            <DeletePoolButton poolId={pool.id} poolName={pool.name} />
          </>
        ) : (
          <>
            <dl className="glass p-4 flex flex-col gap-1 text-xs">
              <div className="flex justify-between"><dt className="text-ocean-400">Volume</dt><dd className="text-white">{pool.volume.toLocaleString("pt-BR")} L</dd></div>
              {pool.surface_area_m2 ? (
                <div className="flex justify-between"><dt className="text-ocean-400">Área</dt><dd className="text-white">{Number(pool.surface_area_m2).toLocaleString("pt-BR")} m²</dd></div>
              ) : null}
              <p className="text-[11px] text-ocean-400/80 mt-1">Só quem administra a piscina altera o cadastro.</p>
            </dl>
            <LeavePoolButton poolId={pool.id} poolName={pool.name} />
          </>
        )}
      </div>
    </main>
  );
}
