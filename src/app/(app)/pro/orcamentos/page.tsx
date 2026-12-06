import Link from "next/link";
import { redirect } from "next/navigation";
import { BudgetStatusBadge } from "@/components/pro/BudgetStatusBadge";
import { ProHeader } from "@/components/pro/ProHeader";
import { primaryButton } from "@/components/pro/styles";
import { budgetNumber, formatDay, isBudgetExpired } from "@/lib/erp";
import { formatCurrency } from "@/lib/finance";
import { getBudgets, getClients } from "@/lib/supabase/queries";
import { forActiveOrg, getProContext } from "@/lib/supabase/proContext";
import { getTodayBrazil } from "@/lib/utils/date";

export default async function OrcamentosPage() {
  // Starts with the company in the cookie, together with getProContext (RLS: admins only)
  const [ctx, data] = await Promise.all([
    getProContext(),
    forActiveOrg((orgId) => Promise.all([getBudgets(orgId), getClients(orgId)])),
  ]);
  if (!ctx?.isAdmin || !data) redirect("/pro");
  const [budgets, clients] = data;
  const today = getTodayBrazil();
  const clientName = (id: string) => clients?.find((c) => c.id === id)?.name ?? "Cliente";
  const newButton = (
    <Link href="/pro/orcamentos/novo" className={`${primaryButton} py-2 text-xs`}>+ Orçamento</Link>
  );

  return (
    <main className="pb-24 max-w-lg mx-auto w-full">
      <ProHeader ctx={ctx} title="Orçamentos" action={budgets !== null ? newButton : undefined} />
      <div className="px-4 flex flex-col gap-3">
        {budgets === null ? (
          <p role="status" className="glass p-4 text-sm text-status-warning">
            <span aria-hidden>⚠ </span>Não foi possível carregar os orçamentos (a migration 019 foi aplicada?).
          </p>
        ) : budgets.length === 0 ? (
          <div className="glass p-6 text-center flex flex-col gap-3 items-center">
            <span className="text-3xl" aria-hidden>🧾</span>
            <p className="text-sm text-white font-medium">Nenhum orçamento ainda</p>
            <p className="text-xs text-ocean-400">Monte o orçamento, envie o PDF pelo WhatsApp e acompanhe a resposta do cliente.</p>
            {newButton}
          </div>
        ) : (
          <ul className="flex flex-col gap-2">
            {budgets.map((b) => (
              <li key={b.id}>
                <Link href={`/pro/orcamentos/${b.id}`} className="glass p-4 flex justify-between gap-3 hover:bg-white/5">
                  <span className="min-w-0">
                    <span className="block text-sm text-white break-words">{b.title}</span>
                    <span className="block text-[11px] text-ocean-400">
                      {budgetNumber(b.number)} · {clientName(b.client_id)}
                      {b.valid_until && ` · válido até ${formatDay(b.valid_until)}`}
                    </span>
                  </span>
                  <span className="flex flex-col items-end gap-1 flex-shrink-0">
                    <span className="text-sm font-semibold text-white">{formatCurrency(b.total)}</span>
                    <BudgetStatusBadge status={b.status} expired={isBudgetExpired(b, today)} />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </main>
  );
}
