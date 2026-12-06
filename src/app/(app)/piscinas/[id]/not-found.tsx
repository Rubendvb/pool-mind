import Link from "next/link";

/** Pool deleted, left or never accessible (also covers its sub-pages: equipment, filtration, valve, sharing). */
export default function PoolNotFound() {
  return (
    <main className="pb-24 max-w-lg mx-auto w-full px-4 py-16 flex flex-col items-center gap-4">
      <span className="text-5xl" aria-hidden>🏊</span>
      <div className="text-center">
        <h1 className="text-base font-semibold text-white">Piscina não encontrada</h1>
        <p className="text-sm text-ocean-400 mt-1">
          Ela pode ter sido excluída ou você não tem mais acesso a ela.
        </p>
      </div>
      <Link
        href="/piscinas"
        replace
        className="glass px-5 py-2.5 text-sm font-semibold text-ocean-300 hover:text-white rounded-xl transition-colors"
      >
        Ver minhas piscinas
      </Link>
    </main>
  );
}
