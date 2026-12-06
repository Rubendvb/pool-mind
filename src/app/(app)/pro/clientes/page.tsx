import Link from "next/link";
import { redirect } from "next/navigation";
import { ProHeader } from "@/components/pro/ProHeader";
import { NewClientButton } from "@/components/pro/CrmForms";
import { getClients } from "@/lib/supabase/queries";
import { getLabeledPools, forActiveOrg, getProContext } from "@/lib/supabase/proContext";

export default async function ClientesPage({ searchParams }: { searchParams: Promise<{ arquivados?: string }> }) {
  const showArchived = (await searchParams).arquivados === "1";
  // The company's reads start with the company in the cookie, together with getProContext
  const [ctx, data] = await Promise.all([
    getProContext(),
    forActiveOrg((orgId) => Promise.all([getClients(orgId), getLabeledPools(orgId)])),
  ]);
  if (!ctx || !data) redirect("/pro");
  const [clients, pools] = data;
  const list = (clients ?? []).filter((c) => (showArchived ? c.archived_at : !c.archived_at));
  const unlinked = pools.filter((p) => !p.clientId);

  return (
    <main className="pb-24 max-w-lg mx-auto w-full">
      <ProHeader ctx={ctx} title="Clientes" action={ctx.isAdmin ? <NewClientButton orgId={ctx.org.id} /> : undefined} />
      <div className="px-4 flex flex-col gap-3">
        {clients === null && (
          <p role="status" className="glass p-4 text-sm text-status-warning">
            <span aria-hidden>⚠ </span>Não foi possível carregar os clientes (a migration 018 foi aplicada?).
          </p>
        )}
        {clients !== null && list.length === 0 && (
          <div className="glass p-6 text-center flex flex-col gap-2 items-center">
            <span className="text-3xl" aria-hidden>👤</span>
            <p className="text-sm text-white font-medium">{showArchived ? "Nenhum cliente arquivado" : "Nenhum cliente ainda"}</p>
            <p className="text-xs text-ocean-400">
              {ctx.isAdmin
                ? "Cadastre o cliente, o imóvel e a piscina para agendar atendimentos."
                : "Quem administra a empresa cadastra os clientes."}
            </p>
            {ctx.isAdmin && !showArchived && <NewClientButton orgId={ctx.org.id} />}
          </div>
        )}
        {list.length > 0 && (
          <ul className="flex flex-col gap-2">
            {list.map((c) => {
              const count = pools.filter((p) => p.clientId === c.id).length;
              return (
                <li key={c.id}>
                  <Link href={`/pro/clientes/${c.id}`} className="glass p-3 flex items-center justify-between gap-3 hover:bg-white/5">
                    <div className="min-w-0">
                      <p className="text-sm text-white truncate">{c.name}</p>
                      <p className="text-[11px] text-ocean-400">
                        {count} {count === 1 ? "piscina" : "piscinas"}
                        {c.phone ? ` · ${c.phone}` : ""}
                      </p>
                    </div>
                    <span className="text-ocean-400" aria-hidden>›</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
        {unlinked.length > 0 && !showArchived && (
          <p className="text-[11px] text-ocean-400">
            {unlinked.length} {unlinked.length === 1 ? "piscina da empresa está" : "piscinas da empresa estão"} sem cliente:
            vincule na página do cliente.
          </p>
        )}
        <Link href={showArchived ? "/pro/clientes" : "/pro/clientes?arquivados=1"} className="text-xs text-ocean-400 underline self-center">
          {showArchived ? "Ver clientes ativos" : "Ver arquivados"}
        </Link>
      </div>
    </main>
  );
}
