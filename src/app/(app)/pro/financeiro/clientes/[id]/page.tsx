import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { BudgetStatusBadge } from "@/components/pro/BudgetStatusBadge";
import { ContractActions, NewContractButton } from "@/components/pro/FinanceForms";
import { ProHeader } from "@/components/pro/ProHeader";
import { secondaryButton } from "@/components/pro/styles";
import { budgetNumber, formatDay, isBudgetExpired } from "@/lib/erp";
import { formatCurrency } from "@/lib/finance";
import { getBudgets, getClient, getContracts } from "@/lib/supabase/queries";
import { forActiveOrg, getProContext } from "@/lib/supabase/proContext";
import { getTodayBrazil } from "@/lib/utils/date";
import { idSchema } from "@/lib/validation/common";

// Separate from /pro/clientes/[id] on purpose: that page may be stored on the
// device by the service worker, and money must not be (public/sw.js).

export default async function ContratosClientePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!idSchema.safeParse(id).success) notFound();
  // The client and the company's contracts and budgets load together with the company
  // (RLS: contracts and budgets are visible to admins only)
  const [ctx, client, lists] = await Promise.all([
    getProContext(),
    getClient(id),
    forActiveOrg((orgId) => Promise.all([getContracts(orgId), getBudgets(orgId)])),
  ]);
  if (!ctx?.isAdmin || !lists) redirect("/pro");
  if (!client || client.organization_id !== ctx.org.id) notFound();

  const [allContracts, allBudgets] = lists;
  const contracts = allContracts?.filter((c) => c.client_id === client.id) ?? null;
  const budgets = allBudgets?.filter((b) => b.client_id === client.id) ?? null;
  const today = getTodayBrazil();

  return (
    <main className="pb-24 max-w-lg mx-auto w-full">
      <ProHeader ctx={ctx} title={client.name} />
      <div className="px-4 flex flex-col gap-4">
        <Link href={`/pro/clientes/${client.id}`} className="py-1 text-xs text-ocean-400 hover:underline self-start">← Dados do cliente</Link>
        {(contracts === null || budgets === null) && (
          <p role="status" className="glass p-4 text-sm text-status-warning">
            <span aria-hidden>⚠ </span>Não foi possível carregar todos os dados (a migration 019 foi aplicada?).
          </p>
        )}

        {contracts && (
          <section aria-labelledby="contracts-title" className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <h2 id="contracts-title" className="text-xs font-semibold text-ocean-400 uppercase tracking-wider">Contratos mensais</h2>
              <NewContractButton clientId={client.id} today={today} />
            </div>
            {contracts.length === 0 ? (
              <p className="glass p-4 text-xs text-ocean-300">Nenhum contrato. A mensalidade cadastrada aqui entra na receita de cada mês.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {contracts.map((c) => {
                  const state =
                    c.ends_on !== null && c.ends_on < today
                      ? { icon: "✖", label: "Encerrado", className: "text-ocean-400" }
                      : c.starts_on > today
                        ? { icon: "🗓", label: "Futuro", className: "text-ocean-200" }
                        : { icon: "✓", label: "Ativo", className: "text-status-ok" };
                  return (
                    <li key={c.id} className="glass p-4 flex flex-col gap-1">
                      <p className="flex justify-between gap-3 text-sm text-white">
                        <span className="min-w-0 break-words">{c.description}</span>
                        <span className="whitespace-nowrap font-semibold">{formatCurrency(c.monthly_price)}/mês</span>
                      </p>
                      <p className="text-[11px] text-ocean-300">
                        <span className={state.className}><span aria-hidden>{state.icon} </span>{state.label}</span>
                        {` · desde ${formatDay(c.starts_on)}`}
                        {c.ends_on && ` até ${formatDay(c.ends_on)}`}
                      </p>
                      <ContractActions contract={c} />
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        )}

        {budgets && (
          <section aria-labelledby="budgets-title" className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <h2 id="budgets-title" className="text-xs font-semibold text-ocean-400 uppercase tracking-wider">Orçamentos</h2>
              {!client.archived_at && (
                <Link href={`/pro/orcamentos/novo?cliente=${client.id}`} className={`${secondaryButton} py-2 text-xs`}>+ Orçamento</Link>
              )}
            </div>
            {budgets.length === 0 ? (
              <p className="glass p-4 text-xs text-ocean-300">Nenhum orçamento para este cliente.</p>
            ) : (
              <ul className="glass divide-y divide-white/5">
                {budgets.map((b) => (
                  <li key={b.id}>
                    <Link href={`/pro/orcamentos/${b.id}`} className="px-4 py-3 flex justify-between gap-3 text-sm hover:bg-white/5">
                      <span className="min-w-0 text-white break-words">
                        {b.title}
                        <span className="block text-[11px] text-ocean-400">{budgetNumber(b.number)} · {formatCurrency(b.total)}</span>
                      </span>
                      <BudgetStatusBadge status={b.status} expired={isBudgetExpired(b, today)} />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>
    </main>
  );
}
