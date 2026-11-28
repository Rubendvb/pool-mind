import { notFound } from "next/navigation";
import Link from "next/link";
import { Header } from "@/components/layout/Header";
import { ValveDiagram } from "@/components/equipment/ValveDiagram";
import { getPools } from "@/lib/supabase/queries";
import { VALVE_POSITIONS, VALVE_SAFETY_ALERT } from "@/lib/equipment";

export default async function ValvulaPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const pool = (await getPools()).find((p) => p.id === id);
  if (!pool) notFound();

  return (
    <main className="pb-24 max-w-lg mx-auto w-full">
      <Header
        title="Válvula seletora"
        subtitle={<Link href={`/piscinas/${pool.id}`} className="hover:underline">← {pool.name}</Link>}
      />
      <div className="px-4 flex flex-col gap-4">
        {/* Fixed safety alert (spec §9.3) — stays visible while scrolling */}
        <div
          role="alert"
          className="sticky top-2 z-10 border border-status-danger/50 bg-ocean-950/95 backdrop-blur rounded-xl p-3 flex gap-2 items-start"
        >
          <span aria-hidden className="text-status-danger text-lg leading-none">⚠</span>
          <p className="text-sm font-bold text-status-danger leading-snug">{VALVE_SAFETY_ALERT}</p>
        </div>

        <p className="text-xs text-ocean-400 leading-snug">
          Válvulas de 6 posições, comuns em filtros de areia. Filtros de cartucho não têm retrolavagem: o cartucho é retirado e
          lavado. Os nomes podem variar entre fabricantes — confira o manual da sua válvula.
        </p>

        <nav aria-label="Posições" className="flex flex-wrap gap-2">
          {VALVE_POSITIONS.map((p) => (
            <a key={p.key} href={`#${p.key}`} className="glass px-3 py-1.5 text-xs font-semibold text-ocean-300 hover:text-white rounded-lg">
              {p.label}
            </a>
          ))}
        </nav>

        {VALVE_POSITIONS.map((p, i) => (
          <article key={p.key} id={p.key} className="glass p-4 flex flex-col gap-3 scroll-mt-24" aria-labelledby={`valve-${p.key}`}>
            <header className="flex items-center justify-between gap-2">
              <h2 id={`valve-${p.key}`} className="text-base font-semibold text-white">
                <span className="text-ocean-400 text-sm mr-1">{i + 1}.</span>
                {p.label}
              </h2>
              {p.wastesWater && (
                <span className="text-[10px] uppercase tracking-wider text-status-warning border border-status-warning/30 rounded-md px-1.5 py-0.5">
                  <span aria-hidden>💧 </span>joga água fora
                </span>
              )}
              {p.pumpOff && (
                <span className="text-[10px] uppercase tracking-wider text-status-danger border border-status-danger/30 rounded-md px-1.5 py-0.5">
                  <span aria-hidden>⛔ </span>bomba desligada
                </span>
              )}
            </header>
            <ValveDiagram position={p} />
            <p className="text-sm text-ocean-100">{p.flow}</p>
            <p className="text-xs text-ocean-300">
              <strong className="text-ocean-200">Quando usar: </strong>
              {p.when}
            </p>
            <ul className="flex flex-col gap-1">
              {p.tips.map((t) => (
                <li key={t} className="text-xs text-ocean-400 leading-snug flex gap-1.5">
                  <span aria-hidden>•</span>
                  {t}
                </li>
              ))}
            </ul>
          </article>
        ))}

        <p className="text-[11px] text-ocean-400/70 leading-snug">
          Conteúdo educativo. Siga sempre o manual do fabricante da válvula e do filtro.
        </p>
      </div>
    </main>
  );
}
