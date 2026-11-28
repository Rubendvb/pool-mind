import { PoolForm } from "@/components/pools/PoolForm";

/** Onboarding: first pool, shown on the dashboard when the user has none. */
export function CreatePoolForm() {
  return (
    <div className="px-4">
      <div className="glass-strong p-6 flex flex-col gap-5">
        <div className="text-center">
          <span className="text-4xl">🏊</span>
          <h2 className="text-lg font-bold text-white mt-2">Configurar Piscina</h2>
          <p className="text-sm text-ocean-400 mt-1">
            Informe o formato e as medidas: o volume é calculado para você e usado em todas as dosagens.
          </p>
        </div>
        <PoolForm redirectTo="/" />
      </div>
    </div>
  );
}
