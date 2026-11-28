import { Header } from "@/components/layout/Header";
import { PoolForm } from "@/components/pools/PoolForm";

export default function NovaPiscinaPage() {
  return (
    <main className="pb-24 max-w-lg mx-auto w-full">
      <Header title="Nova piscina" subtitle="Ela passa a ser a piscina ativa ao salvar" />
      <div className="px-4">
        <div className="glass-strong p-5">
          <PoolForm redirectTo="/" />
        </div>
      </div>
    </main>
  );
}
