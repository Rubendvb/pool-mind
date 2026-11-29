import Link from "next/link";
import { redirect } from "next/navigation";
import { BudgetForm } from "@/components/pro/BudgetForm";
import { ProHeader } from "@/components/pro/ProHeader";
import { getClients } from "@/lib/supabase/queries";
import { getProContext } from "@/lib/supabase/proContext";

export default async function NovoOrcamentoPage({ searchParams }: { searchParams: Promise<{ cliente?: string }> }) {
  const ctx = await getProContext();
  if (!ctx?.isAdmin) redirect("/pro");
  const { cliente } = await searchParams;
  const clients = ((await getClients(ctx.org.id)) ?? []).filter((c) => !c.archived_at);

  return (
    <main className="pb-24 max-w-lg mx-auto w-full">
      <ProHeader ctx={ctx} title="Novo orçamento" />
      <div className="px-4 flex flex-col gap-4">
        <Link href="/pro/orcamentos" className="py-1 text-xs text-ocean-400 hover:underline self-start">← Orçamentos</Link>
        {clients.length === 0 ? (
          <div className="glass p-6 text-center flex flex-col gap-2">
            <p className="text-sm text-white font-medium">Cadastre o cliente primeiro</p>
            <Link href="/pro/clientes" className="text-xs text-ocean-300 underline">Ir para Clientes</Link>
          </div>
        ) : (
          <BudgetForm
            clients={clients.map((c) => ({ id: c.id, name: c.name }))}
            defaultClientId={clients.find((c) => c.id === cliente)?.id}
          />
        )}
      </div>
    </main>
  );
}
