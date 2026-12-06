import Link from "next/link";
import { Header } from "@/components/layout/Header";
import { ApplicationsReport } from "@/components/insights/ApplicationsReport";
import { MonthlyFinanceReport } from "@/components/insights/MonthlyFinanceReport";
import { NotificationSetup } from "@/components/push/NotificationSetup";
import { ParameterChartClient } from "@/components/insights/ParameterChartClient";
import { resolveRanges } from "@/lib/chemistry";
import { calcTrend, DEPLETION_SOON_DAYS, depletionText, forecastAll } from "@/lib/intelligence";
import {
  forActivePool,
  getApplications,
  getConsumption,
  getMeasurements,
  getMyOrganizations,
  getPool,
  getPoolAccessMap,
  getPools,
  getProductsForPool,
  getVisibleProducts,
} from "@/lib/supabase/queries";
import { ActivePoolSwitcher } from "@/components/pools/ActivePoolSwitcher";

export default async function InsightsPage() {
  // 200 applications cobre ~6 meses de histórico para o relatório mensal
  // A tendência usa até 100 medições dos últimos 30 dias; o resto da página, as 20 últimas
  // Só as medições dependem da piscina: o resto carrega ao mesmo tempo que ela
  const [pool, pools, recent, applications, consumption] = await Promise.all([
    getPool(),
    getPools(),
    forActivePool((id) => getMeasurements(id, 100)).then((m) => m ?? []),
    getApplications(200),
    getConsumption(),
    // Reused by getProductsForPool below and by ActivePoolSwitcher
    getVisibleProducts(),
    getPoolAccessMap(),
    getMyOrganizations(),
  ]);

  if (!pool) {
    return (
      <main className="pb-24 max-w-lg mx-auto w-full">
        <Header
          title="Insights"
          subtitle="Nenhuma piscina cadastrada"
          action={
            <Link href="/configuracoes" aria-label="Configurações" className="p-2 rounded-xl text-ocean-400/60 hover:text-ocean-300 hover:bg-white/10 transition-all">
              ⚙️
            </Link>
          }
        />
      </main>
    );
  }

  const products = await getProductsForPool(pool.organization_id ?? null);
  const measurements = recent.slice(0, 20);

  const now = new Date();
  const ranges = resolveRanges({ poolType: pool.type, cya: recent[0]?.cya });
  const trends = (["ph", "chlorine", "alkalinity"] as const).map((key) => ({
    key,
    trend: calcTrend(recent.map((m) => ({ at: m.measured_at, value: m[key] })), ranges[key], now),
  }));
  const active = products.filter((p) => p.is_active);
  const forecasts = forecastAll(active, consumption, now);
  const forecastList = active
    .flatMap((product) => {
      const forecast = forecasts.get(product.id);
      return forecast ? [{ product, forecast }] : [];
    })
    .sort((a, b) => (a.forecast.days ?? Infinity) - (b.forecast.days ?? Infinity) || a.product.name.localeCompare(b.product.name));

  const avgPh = measurements.length
    ? (measurements.reduce((s, m) => s + m.ph, 0) / measurements.length).toFixed(2)
    : "—";
  const avgChlor = measurements.length
    ? (measurements.reduce((s, m) => s + m.chlorine, 0) / measurements.length).toFixed(2)
    : "—";

  return (
    <main className="pb-24 max-w-lg mx-auto w-full">
      <Header
        title="Insights"
        subtitle={<ActivePoolSwitcher pools={pools} activeId={pool.id} />}
        action={
          <Link
            href="/configuracoes"
            aria-label="Configurações"
            className="p-2 rounded-xl text-ocean-400/60 hover:text-ocean-300 hover:bg-white/10 transition-all"
          >
            ⚙️
          </Link>
        }
      />

      <div className="px-4 flex flex-col gap-4">
        {/* Resumo */}
        <div className="grid grid-cols-3 gap-3">
          {[
            { label: "Medições", value: measurements.length },
            { label: "pH médio", value: avgPh },
            { label: "Cloro médio", value: avgChlor },
          ].map(({ label, value }) => (
            <div key={label} className="glass p-3 text-center">
              <p className="text-xl font-bold text-white">{value}</p>
              <p className="text-[10px] text-ocean-400 mt-0.5">{label}</p>
            </div>
          ))}
        </div>

        {/* Notificações */}
        <section>
          <h2 className="text-xs font-semibold text-ocean-400 uppercase tracking-wider mb-2">
            Notificações
          </h2>
          <NotificationSetup />
        </section>

        {/* Gráficos */}
        {measurements.length >= 2 ? (
          <section>
            <h2 className="text-xs font-semibold text-ocean-400 uppercase tracking-wider mb-2">
              Evolução dos Parâmetros
            </h2>
            <ParameterChartClient measurements={measurements} trends={trends} />
          </section>
        ) : (
          <div className="glass p-4 text-center">
            <p className="text-sm text-ocean-300">Registre pelo menos 2 medições para ver os gráficos.</p>
          </div>
        )}

        {/* Previsão de estoque */}
        <section>
          <h2 className="text-xs font-semibold text-ocean-400 uppercase tracking-wider mb-2">
            Previsão de Estoque
          </h2>
          <div className="glass p-4 flex flex-col gap-2">
            {forecastList.length > 0 ? (
              <ul className="flex flex-col gap-2">
                {forecastList.map(({ product, forecast }) => {
                  const soon = forecast.days !== null && forecast.days <= DEPLETION_SOON_DAYS;
                  return (
                    <li key={product.id} className="flex justify-between gap-3 text-xs">
                      <Link href={`/produtos/${product.id}`} className="text-white underline min-w-0 break-words">
                        {product.name}
                      </Link>
                      <span className={`text-right ${soon ? "text-status-warning" : "text-ocean-300"}`}>
                        {soon && <span aria-hidden>⚠ </span>}
                        {depletionText(forecast)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-sm text-ocean-300">
                Ainda não há histórico suficiente. A previsão aparece para produtos com estoque controlado há pelo menos 14
                dias e usados em 3 dias diferentes.
              </p>
            )}
            <p className="text-[11px] text-ocean-400">
              Estimativa pelo uso médio dos últimos 90 dias, somando todas as piscinas onde o produto é usado.
            </p>
          </div>
        </section>

        {/* Relatório financeiro mensal */}
        <section>
          <h2 className="text-xs font-semibold text-ocean-400 uppercase tracking-wider mb-2">
            Gastos por Mês
          </h2>
          <MonthlyFinanceReport applications={applications} />
        </section>

        {/* Histórico de aplicações */}
        <section>
          <h2 className="text-xs font-semibold text-ocean-400 uppercase tracking-wider mb-2">
            Histórico de Aplicações
          </h2>
          <ApplicationsReport applications={applications} />
        </section>
      </div>
    </main>
  );
}
