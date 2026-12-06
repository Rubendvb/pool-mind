import Link from "next/link";
import { redirect } from "next/navigation";
import { CostSettingsButton } from "@/components/pro/FinanceForms";
import { ProHeader } from "@/components/pro/ProHeader";
import { addMonths, describeAudit, formatMonth, isMonth, monthRange, summarizeMonth, visitCost } from "@/lib/erp";
import { dayKey, formatDayLabel } from "@/lib/fieldService";
import { formatCurrency } from "@/lib/finance";
import {
  getAuditLog,
  getClients,
  getCompletedBudgets,
  getContracts,
  getCostSettings,
  getLooseCosts,
  getTeam,
  getVisitCosts,
} from "@/lib/supabase/queries";
import { getLabeledPools, forActiveOrg, getProContext } from "@/lib/supabase/proContext";
import { formatDateTimeBR, getTodayBrazil } from "@/lib/utils/date";

function Row({ label, value, strong = false }: { label: string; value: number; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-3 ${strong ? "text-sm font-semibold text-white" : "text-xs text-ocean-300"}`}>
      <dt>{label}</dt>
      <dd className="whitespace-nowrap">{formatCurrency(value)}</dd>
    </div>
  );
}

/** Result with sign, icon and text: never color alone */
function Result({ value }: { value: number }) {
  const positive = value >= 0;
  return (
    <span className={`whitespace-nowrap ${positive ? "text-status-ok" : "text-status-danger"}`}>
      <span aria-hidden>{positive ? "▲ " : "▼ "}</span>
      <span className="sr-only">{positive ? "Lucro: " : "Prejuízo: "}</span>
      {formatCurrency(value)}
    </span>
  );
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function formatHours(minutes: number): string {
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")} min`;
}

export default async function FinanceiroPage({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  const { mes } = await searchParams;
  const current = getTodayBrazil().slice(0, 7);
  const month = isMonth(mes) && mes <= current ? mes : current;
  const { from, to } = monthRange(month);

  // The company's reads start with the company in the cookie, together with
  // getProContext (RLS: the financial tables are visible to admins only)
  const [ctx, data] = await Promise.all([
    getProContext(),
    forActiveOrg((orgId) =>
      Promise.all([
        getVisitCosts(orgId, from, to),
        getLooseCosts(orgId, from, to),
        getContracts(orgId),
        getCompletedBudgets(orgId, from, to),
        getCostSettings(orgId),
        getClients(orgId),
        getTeam(orgId),
        getLabeledPools(orgId),
        getAuditLog(orgId),
      ])
    ),
  ]);
  if (!ctx?.isAdmin || !data) redirect("/pro");
  const orgId = ctx.org.id;
  const [visits, loose, contracts, budgets, settings, clients, team, pools, audit] = data;

  if (!visits || !loose || !contracts || !budgets) {
    return (
      <main className="pb-24 max-w-lg mx-auto w-full">
        <ProHeader ctx={ctx} title="Financeiro" />
        <p role="status" className="glass mx-4 p-4 text-sm text-status-warning">
          <span aria-hidden>⚠ </span>Não foi possível carregar os dados (a migration 019 foi aplicada?). Nenhum total é mostrado com dados incompletos.
        </p>
      </main>
    );
  }

  const s = summarizeMonth({ month, visits, loose, contracts, budgets });
  const empty = s.revenue.total === 0 && s.cost.total === 0 && visits.length === 0 && loose.length === 0;
  const clientName = (id: string | null) =>
    id === null ? "Sem cliente vinculado" : clients?.find((c) => c.id === id)?.name ?? "Cliente";
  const person = (id: string | null) =>
    id === null ? "Sem técnico" : team.find((m) => m.user_id === id)?.email ?? "Ex-membro da equipe";

  return (
    <main className="pb-24 max-w-lg mx-auto w-full">
      <ProHeader ctx={ctx} title="Financeiro" />
      <div className="px-4 flex flex-col gap-4">
        <nav aria-label="Mês" className="flex items-center justify-between gap-2">
          <Link href={`/pro/financeiro?mes=${addMonths(month, -1)}`} className="glass px-4 py-3 text-sm text-ocean-200" aria-label={`Mês anterior: ${formatMonth(addMonths(month, -1))}`}>‹</Link>
          <h2 className="text-sm font-semibold text-white text-center">
            {formatMonth(month)}
            {month === current && <span className="block text-[11px] font-normal text-ocean-400">mês em andamento: contratos já contam o mês inteiro</span>}
          </h2>
          {month < current ? (
            <Link href={`/pro/financeiro?mes=${addMonths(month, 1)}`} className="glass px-4 py-3 text-sm text-ocean-200" aria-label={`Próximo mês: ${formatMonth(addMonths(month, 1))}`}>›</Link>
          ) : (
            <span className="w-11" aria-hidden />
          )}
        </nav>

        {empty ? (
          <div className="glass p-6 text-center flex flex-col gap-2 items-center">
            <span className="text-3xl" aria-hidden>📊</span>
            <p className="text-sm text-white font-medium">Nada neste mês</p>
            <p className="text-xs text-ocean-400">
              Entram aqui os contratos mensais (na página do cliente), os atendimentos concluídos e os orçamentos concluídos.
            </p>
            <Link href="/pro/clientes" className="text-xs text-ocean-200 underline py-2">Ir para Clientes</Link>
          </div>
        ) : (
          <>
            <section aria-labelledby="result-title" className="glass p-4 flex flex-col gap-3">
              <div className="flex justify-between items-baseline gap-3">
                <h3 id="result-title" className="text-sm font-semibold text-white">Resultado</h3>
                <p className="text-xl font-bold"><Result value={s.result} /></p>
              </div>
              {s.margin !== null && (
                <p className="text-xs text-ocean-300">
                  Margem: {s.margin.toLocaleString("pt-BR", { style: "percent", maximumFractionDigits: 1 })}
                </p>
              )}
              {s.incomplete && (
                <div role="note" className="text-xs text-status-warning flex flex-col gap-1">
                  <p className="font-semibold"><span aria-hidden>⚠ </span>Custos incompletos: o resultado real é menor ou igual a este.</p>
                  <ul className="list-disc pl-5">
                    {s.missing.visitsWithoutLabor > 0 && (
                      <li>{plural(s.missing.visitsWithoutLabor, "atendimento", "atendimentos")} sem custo da hora</li>
                    )}
                    {s.missing.visitsWithoutFixed > 0 && (
                      <li>{plural(s.missing.visitsWithoutFixed, "atendimento", "atendimentos")} sem custo fixo</li>
                    )}
                    {s.missing.unpricedApplications > 0 && (
                      <li>{plural(s.missing.unpricedApplications, "aplicação", "aplicações")} de produto sem preço</li>
                    )}
                  </ul>
                </div>
              )}
              <dl className="flex flex-col gap-1">
                <Row label="Receita" value={s.revenue.total} strong />
                <Row label="Contratos mensais" value={s.revenue.contracts} />
                <Row label="Atendimentos avulsos" value={s.revenue.visits} />
                <Row label="Orçamentos concluídos" value={s.revenue.budgets} />
              </dl>
              <dl className="flex flex-col gap-1 border-t border-white/10 pt-3">
                <Row label="Custos" value={s.cost.total} strong />
                <Row label="Produtos nos atendimentos" value={s.cost.material} />
                <Row label="Produtos fora de atendimento" value={s.cost.looseMaterial} />
                <Row label="Mão de obra" value={s.cost.labor} />
                <Row label="Custo fixo dos atendimentos" value={s.cost.fixed} />
                <Row label="Outros" value={s.cost.other} />
              </dl>
              <p className="text-[11px] text-ocean-400">
                Valores previstos, por mês do serviço: não é fluxo de caixa. Pagamentos, impostos, despesas gerais e perdas de estoque não entram.
              </p>
            </section>

            {s.byClient.length > 0 && (
              <section aria-labelledby="clients-title" className="flex flex-col gap-2">
                <h3 id="clients-title" className="text-xs font-semibold text-ocean-400 uppercase tracking-wider">Por cliente</h3>
                <ul className="glass divide-y divide-white/5">
                  {s.byClient.map((c) => (
                    <li key={c.clientId ?? "none"} className="px-4 py-3 flex justify-between gap-3 text-sm">
                      <span className="min-w-0 text-white break-words">
                        {c.clientId ? (
                          <Link href={`/pro/financeiro/clientes/${c.clientId}`} className="underline">{clientName(c.clientId)}</Link>
                        ) : (
                          clientName(null)
                        )}
                        <span className="block text-[11px] text-ocean-400">
                          Receita {formatCurrency(c.revenue)} · custo {formatCurrency(c.cost)} · {plural(c.visits, "atendimento", "atendimentos")}
                        </span>
                      </span>
                      <Result value={c.result} />
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {s.byTechnician.length > 0 && (
              <section aria-labelledby="team-title" className="flex flex-col gap-2">
                <h3 id="team-title" className="text-xs font-semibold text-ocean-400 uppercase tracking-wider">Equipe</h3>
                <ul className="glass divide-y divide-white/5">
                  {s.byTechnician.map((t) => (
                    <li key={t.technicianId ?? "none"} className="px-4 py-3 text-sm text-white break-words">
                      {person(t.technicianId)}
                      <span className="block text-[11px] text-ocean-400">
                        {plural(t.visits, "atendimento", "atendimentos")} · {formatHours(t.minutes)} · custo {formatCurrency(t.cost)}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {visits.length > 0 && (
              <section aria-labelledby="visits-title" className="flex flex-col gap-2">
                <h3 id="visits-title" className="text-xs font-semibold text-ocean-400 uppercase tracking-wider">Atendimentos concluídos</h3>
                <ul className="glass divide-y divide-white/5">
                  {visits.map((v) => {
                    const cost = visitCost(v);
                    const pool = pools.find((p) => p.id === v.pool_id);
                    return (
                      <li key={v.visit_id}>
                        <Link href={`/pro/financeiro/atendimentos/${v.visit_id}`} className="px-4 py-3 flex justify-between gap-3 text-sm hover:bg-white/5">
                          <span className="min-w-0 text-white break-words">
                            {pool?.name ?? "Piscina"}
                            <span className="block text-[11px] text-ocean-400">
                              {formatDayLabel(dayKey(v.check_out_at))} · {clientName(v.client_id)}
                            </span>
                          </span>
                          <span className="text-right text-ocean-200 whitespace-nowrap">
                            {formatCurrency(cost.total)}
                            {!cost.complete && (
                              <span className="block text-[11px] text-status-warning"><span aria-hidden>⚠ </span>incompleto</span>
                            )}
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}
          </>
        )}

        <section aria-labelledby="settings-title" className="glass p-4 flex flex-col gap-3">
          <h3 id="settings-title" className="text-sm font-semibold text-white">Custos padrão</h3>
          <dl className="flex flex-col gap-1 text-xs text-ocean-300">
            <div className="flex justify-between gap-3">
              <dt>Hora de trabalho</dt>
              <dd>{settings.labor_cost_per_hour === null ? "Não configurado" : formatCurrency(settings.labor_cost_per_hour)}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt>Fixo por atendimento</dt>
              <dd>{settings.visit_fixed_cost === null ? "Não configurado" : formatCurrency(settings.visit_fixed_cost)}</dd>
            </div>
          </dl>
          <CostSettingsButton orgId={orgId} settings={settings} />
        </section>

        {audit.length > 0 && (
          <details className="glass p-4">
            <summary className="text-sm font-semibold text-white cursor-pointer py-1">Histórico de alterações</summary>
            <ul className="flex flex-col divide-y divide-white/5 mt-2">
              {audit.map((entry) => {
                const { title, changes } = describeAudit(entry);
                return (
                  <li key={entry.id} className="py-2 text-xs text-ocean-300 break-words">
                    <span className="text-white">{title}</span>
                    {changes.length > 0 && <span className="block">{changes.join(" · ")}</span>}
                    <span className="block text-[11px] text-ocean-400">
                      {formatDateTimeBR(entry.at)}
                      {entry.actor_id && ` · ${person(entry.actor_id)}`}
                    </span>
                  </li>
                );
              })}
            </ul>
          </details>
        )}
      </div>
    </main>
  );
}
