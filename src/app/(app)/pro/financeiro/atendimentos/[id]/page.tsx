import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { VisitFinancialsButton } from "@/components/pro/FinanceForms";
import { ProHeader } from "@/components/pro/ProHeader";
import { visitCost } from "@/lib/erp";
import { dayKey, formatDayLabel, formatTimeBR } from "@/lib/fieldService";
import { formatCurrency } from "@/lib/finance";
import { getVisitCost } from "@/lib/supabase/queries";
import { getLabeledPools, forActiveOrg, getProContext } from "@/lib/supabase/proContext";
import { idSchema } from "@/lib/validation/common";

// Separate from /pro/atendimentos/[id] on purpose: that page is stored on the
// device for offline use, and money must not be (public/sw.js skips /pro/financeiro).

export default async function CustoAtendimentoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!idSchema.safeParse(id).success) notFound();
  // Starts with the company in the cookie, together with getProContext (RLS: admins only)
  const [ctx, data] = await Promise.all([
    getProContext(),
    forActiveOrg((orgId) => Promise.all([getVisitCost(orgId, id), getLabeledPools(orgId)])),
  ]);
  if (!ctx?.isAdmin || !data) redirect("/pro");
  const [row, pools] = data;
  if (!row) notFound();

  const cost = visitCost(row);
  const pool = pools.find((p) => p.id === row.pool_id);
  const lines: { label: string; value: number | null; hint?: string }[] = [
    {
      label: "Produtos",
      value: cost.material,
      hint: row.material_unpriced > 0 ? `${row.material_unpriced} de ${row.material_count} aplicações sem preço` : undefined,
    },
    { label: `Mão de obra (${cost.minutes} min)`, value: cost.labor },
    { label: "Custo fixo", value: cost.fixed },
    { label: "Outros", value: cost.other },
  ];

  return (
    <main className="pb-24 max-w-lg mx-auto w-full">
      <ProHeader ctx={ctx} title="Custo do atendimento" />
      <div className="px-4 flex flex-col gap-4">
        <Link href={`/pro/financeiro?mes=${dayKey(row.check_out_at).slice(0, 7)}`} className="py-1 text-xs text-ocean-400 hover:underline self-start">
          ← Financeiro
        </Link>
        <section aria-label="Atendimento" className="glass p-4 flex flex-col gap-1">
          <p className="text-sm font-semibold text-white">{pool?.name ?? "Piscina"}</p>
          <p className="text-xs text-ocean-300">
            {formatDayLabel(dayKey(row.check_in_at))}, {formatTimeBR(row.check_in_at)}–{formatTimeBR(row.check_out_at)}
            {pool?.group && ` · ${pool.group}`}
          </p>
          <Link href={`/pro/atendimentos/${id}`} className="py-1 text-xs text-ocean-200 underline self-start">Ver o atendimento</Link>
        </section>

        <section aria-labelledby="cost-title" className="glass p-4 flex flex-col gap-3">
          <h2 id="cost-title" className="text-sm font-semibold text-white">Custos</h2>
          <dl className="flex flex-col gap-2 text-sm">
            {lines.map((l) => (
              <div key={l.label} className="flex justify-between gap-3 text-ocean-300">
                <dt>
                  {l.label}
                  {l.hint && <span className="block text-[11px] text-status-warning"><span aria-hidden>⚠ </span>{l.hint}</span>}
                </dt>
                <dd className="whitespace-nowrap">{l.value === null ? "Não informado" : formatCurrency(l.value)}</dd>
              </div>
            ))}
            <div className="flex justify-between gap-3 font-semibold text-white border-t border-white/10 pt-2">
              <dt>{cost.complete ? "Total" : "Total conhecido"}</dt>
              <dd className="whitespace-nowrap">{formatCurrency(cost.total)}</dd>
            </div>
            <div className="flex justify-between gap-3 text-ocean-300">
              <dt>Preço cobrado</dt>
              <dd className="whitespace-nowrap">{row.price === null ? "Contrato, orçamento ou não informado" : formatCurrency(row.price)}</dd>
            </div>
            {row.price !== null && (
              <div className="flex justify-between gap-3 font-semibold text-white">
                <dt>{cost.complete ? "Resultado" : "Resultado (no máximo)"}</dt>
                <dd className="whitespace-nowrap">{formatCurrency(row.price - cost.total)}</dd>
              </div>
            )}
          </dl>
          {row.notes && <p className="text-xs text-ocean-300 whitespace-pre-line">{row.notes}</p>}
          <VisitFinancialsButton row={row} />
        </section>
        <p className="text-[11px] text-ocean-400">
          Produtos: o que a equipe registrou entre o check-in e o check-out, pelo custo do lote. Etapas marcadas como “Feito” (sem débito de estoque) não têm custo.
        </p>
      </div>
    </main>
  );
}
