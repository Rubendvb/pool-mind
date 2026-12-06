import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { BudgetPdfPanel, BudgetStatusButtons, DeleteBudgetButton } from "@/components/pro/BudgetActions";
import { BudgetForm } from "@/components/pro/BudgetForm";
import { BudgetStatusBadge } from "@/components/pro/BudgetStatusBadge";
import { ProHeader } from "@/components/pro/ProHeader";
import { budgetNumber, budgetSubtotal, formatDay, isBudgetExpired } from "@/lib/erp";
import { dayKey } from "@/lib/fieldService";
import { formatCurrency } from "@/lib/finance";
import { getBudget, getClient } from "@/lib/supabase/queries";
import { getProContext } from "@/lib/supabase/proContext";
import { getTodayBrazil } from "@/lib/utils/date";
import { idSchema } from "@/lib/validation/common";

export default async function OrcamentoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!idSchema.safeParse(id).success) notFound();
  // The budget loads together with the company (RLS: admins only), its client right after it
  const [ctx, budget, client] = await Promise.all([
    getProContext(),
    getBudget(id),
    getBudget(id).then((b) => (b ? getClient(b.client_id) : null)),
  ]);
  if (!ctx?.isAdmin) redirect("/pro");
  if (!budget || budget.organization_id !== ctx.org.id) notFound();
  const expired = isBudgetExpired(budget, getTodayBrazil());
  const draft = budget.status === "draft";

  return (
    <main className="pb-24 max-w-lg mx-auto w-full">
      <ProHeader ctx={ctx} title={`Orçamento ${budgetNumber(budget.number)}`} />
      <div className="px-4 flex flex-col gap-4">
        <Link href="/pro/orcamentos" className="py-1 text-xs text-ocean-400 hover:underline self-start">← Orçamentos</Link>

        <section aria-label="Resumo" className="glass p-4 flex flex-col gap-2">
          <div className="flex justify-between items-start gap-3">
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-white break-words">{budget.title}</h2>
              <Link href={`/pro/financeiro/clientes/${budget.client_id}`} className="text-xs text-ocean-200 underline">{client?.name ?? "Cliente"}</Link>
            </div>
            <BudgetStatusBadge status={budget.status} expired={expired} />
          </div>
          <p className="text-xs text-ocean-300">
            {budget.valid_until ? `Válido até ${formatDay(budget.valid_until)}` : "Sem prazo de validade"}
            {budget.sent_at && ` · enviado em ${formatDay(dayKey(budget.sent_at))}`}
            {budget.completed_at && ` · concluído em ${formatDay(dayKey(budget.completed_at))}`}
          </p>
          {expired && (
            <p role="status" className="text-xs text-status-warning">
              <span aria-hidden>⚠ </span>
              {draft ? "Atualize a validade antes de enviar." : "Para o cliente aprovar, reabra o orçamento e atualize a validade."}
            </p>
          )}
        </section>

        {draft ? (
          // Remounts with the saved values after each save
          <BudgetForm
            key={JSON.stringify([budget.title, budget.valid_until, budget.notes, budget.discount, budget.items])}
            clients={[]}
            draft={{
              id: budget.id,
              clientId: budget.client_id,
              title: budget.title,
              validUntil: budget.valid_until,
              notes: budget.notes,
              discount: budget.discount,
              items: budget.items,
            }}
          />
        ) : (
          <section aria-labelledby="items-title" className="glass p-4 flex flex-col gap-2">
            <h2 id="items-title" className="text-sm font-semibold text-white">Itens</h2>
            <ul className="divide-y divide-white/5">
              {budget.items.map((item) => (
                <li key={item.id} className="py-2 flex justify-between gap-3 text-sm">
                  <span className="min-w-0 text-white break-words">
                    {item.description}
                    <span className="block text-[11px] text-ocean-400">
                      {item.kind === "service" ? "Serviço" : "Produto"} · {item.quantity.toLocaleString("pt-BR")} × {formatCurrency(item.unit_price)}
                    </span>
                  </span>
                  <span className="text-ocean-200 whitespace-nowrap">{formatCurrency(item.line_total)}</span>
                </li>
              ))}
            </ul>
            {budget.discount > 0 && (
              <>
                <p className="flex justify-between text-xs text-ocean-300"><span>Subtotal</span><span>{formatCurrency(budgetSubtotal(budget.items))}</span></p>
                <p className="flex justify-between text-xs text-ocean-300"><span>Desconto</span><span>−{formatCurrency(budget.discount)}</span></p>
              </>
            )}
            <p className="flex justify-between text-sm font-semibold text-white"><span>Total</span><span>{formatCurrency(budget.total)}</span></p>
            {budget.notes && <p className="text-xs text-ocean-300 whitespace-pre-line border-t border-white/10 pt-2">{budget.notes}</p>}
          </section>
        )}

        {!draft && <BudgetPdfPanel budgetId={budget.id} />}

        <section aria-labelledby="status-title" className="glass p-4 flex flex-col gap-3">
          <h2 id="status-title" className="text-sm font-semibold text-white">Situação</h2>
          {draft && (
            <p className="text-xs text-ocean-300">
              Salve as alterações antes. Depois de marcar como enviado, o orçamento fica travado e o PDF é liberado.
            </p>
          )}
          {budget.status === "approved" && (
            <p className="text-xs text-ocean-300">
              Ao marcar como concluído, o valor entra na receita do mês. Não informe o mesmo valor como preço do atendimento nem crie um contrato para ele.
            </p>
          )}
          <BudgetStatusButtons budgetId={budget.id} status={budget.status} />
        </section>

        {draft && <DeleteBudgetButton budgetId={budget.id} />}
      </div>
    </main>
  );
}
