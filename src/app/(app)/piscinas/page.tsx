import Link from "next/link";
import { Header } from "@/components/layout/Header";
import { SetActivePoolButton } from "@/components/pools/SetActivePoolButton";
import { getPool, getPoolAccessMap, getPools } from "@/lib/supabase/queries";
import { ACCESS_LABEL } from "@/lib/sharing";
import type { PoolShape, PoolType } from "@/types";

const SHAPE_LABEL: Record<PoolShape, string> = {
  rectangular: "Retangular",
  square: "Quadrada",
  round: "Redonda",
  oval: "Oval",
  free: "Formato livre",
};

const LINING_LABEL: Record<PoolType, string> = {
  vinil: "Vinil",
  fibra: "Fibra",
  alvenaria: "Alvenaria",
  azulejo: "Azulejo",
  pastilha: "Pastilha",
  pintura: "Pintura",
  outro: "Outro",
};

export default async function PiscinasPage() {
  const [pools, active, accessMap] = await Promise.all([getPools(), getPool(), getPoolAccessMap()]);

  return (
    <main className="pb-24 max-w-lg mx-auto w-full">
      <Header
        title="Minhas Piscinas"
        subtitle={`${pools.length} piscina${pools.length !== 1 ? "s" : ""}`}
        action={
          <Link
            href="/piscinas/nova"
            className="glass px-4 py-2 text-sm font-semibold text-ocean-300 hover:text-white transition-colors rounded-xl"
          >
            + Nova
          </Link>
        }
      />
      <div className="px-4 flex flex-col gap-3">
        {pools.length === 0 && (
          <div className="glass p-6 text-center">
            <span className="text-3xl">🏊</span>
            <p className="text-sm text-ocean-300 mt-2">Nenhuma piscina cadastrada.</p>
            <Link href="/piscinas/nova" className="text-xs text-ocean-400 underline mt-1 inline-block">
              Cadastrar a primeira
            </Link>
          </div>
        )}

        {pools.map((p) => {
          const isActive = p.id === active?.id;
          // null map = migration 017 not applied: every visible pool is the user's own
          const access = accessMap ? accessMap[p.id] ?? null : "manage";
          const shared = access !== null && access !== "manage";
          return (
            <div key={p.id} className={`glass p-4 flex flex-col gap-2 ${isActive ? "ring-1 ring-ocean-500" : ""}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white truncate">{p.name}</p>
                  <p className="text-xs text-ocean-400">
                    {SHAPE_LABEL[p.shape ?? "free"]} · {LINING_LABEL[p.type]}
                  </p>
                  {shared && (
                    <p className="text-[10px] mt-1 inline-block font-semibold px-2 py-0.5 rounded-full border border-ocean-500/30 bg-ocean-500/10 text-ocean-200">
                      <span aria-hidden>👥 </span>Compartilhada · {ACCESS_LABEL[access]}
                    </p>
                  )}
                </div>
                {isActive ? (
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full border border-status-ok/30 bg-status-ok/10 text-status-ok">
                    ✓ Ativa
                  </span>
                ) : (
                  <SetActivePoolButton poolId={p.id} poolName={p.name} />
                )}
              </div>
              <div className="flex items-center justify-between text-xs text-ocean-300">
                <span>
                  <strong className="text-white">{p.volume.toLocaleString("pt-BR")} L</strong>
                  {p.surface_area_m2 ? ` · ${Number(p.surface_area_m2).toLocaleString("pt-BR")} m²` : ""}
                </span>
                <Link href={`/piscinas/${p.id}`} className="text-ocean-400 underline">
                  {shared ? "Detalhes" : "Detalhes e edição"}
                </Link>
              </div>
            </div>
          );
        })}
      </div>
    </main>
  );
}
