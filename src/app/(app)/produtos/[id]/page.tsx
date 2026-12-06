import Link from "next/link";
import { notFound } from "next/navigation";
import { Header } from "@/components/layout/Header";
import { LotActions, StockEntryButton, StopTrackingButton } from "@/components/products/StockControls";
import { expiryStatus, formatDay, isLowStock, lowStockThreshold, sortLotsForUse, stockValue, type ExpiryStatus } from "@/lib/erp";
import { isOrgAdmin } from "@/lib/fieldService";
import { formatCurrency } from "@/lib/finance";
import { depletionText, forecastAll } from "@/lib/intelligence";
import { getConsumption, getMyOrganizations, getProduct, getProductLots, getStockMovements, getTeam } from "@/lib/supabase/queries";
import { formatDateTimeBR, getTodayBrazil } from "@/lib/utils/date";
import { idSchema } from "@/lib/validation/common";

const EXPIRY: Record<ExpiryStatus, { icon: string; label: string; className: string }> = {
  none: { icon: "–", label: "Sem validade", className: "text-ocean-400" },
  ok: { icon: "✓", label: "Na validade", className: "text-status-ok" },
  soon: { icon: "⏳", label: "Vence em breve", className: "text-status-warning" },
  expired: { icon: "✖", label: "Vencido", className: "text-status-danger" },
};

const qty = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 3 });

export default async function EstoqueProdutoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!idSchema.safeParse(id).success) notFound();
  // Everything by the id from the URL, together with the product (RLS limits all of it);
  // only the team waits for the product, to know its company
  const [product, orgs, lots, movements, consumption, team] = await Promise.all([
    getProduct(id),
    getMyOrganizations(),
    getProductLots(id),
    getStockMovements(id),
    getConsumption(),
    getProduct(id).then((p) => (p?.organization_id ? getTeam(p.organization_id) : [])),
  ]);
  if (!product) notFound();

  const orgId = product.organization_id ?? null;
  const org = orgs.find((o) => o.id === orgId);
  const canManage = !orgId || isOrgAdmin(org?.role);
  const today = getTodayBrazil();
  const open = sortLotsForUse((lots ?? []).filter((l) => l.quantity > 0), today);
  const empty = (lots ?? []).filter((l) => l.quantity <= 0);
  const value = open.length ? stockValue(product, open) : null;
  const tracked = product.quantity !== null;
  const low = isLowStock(product);
  const forecast = forecastAll([product], consumption, new Date()).get(product.id);
  const lotName = (lotId: string) => (lots ?? []).find((l) => l.id === lotId)?.lot_code ?? null;
  const person = (userId: string | null) => team.find((m) => m.user_id === userId)?.email ?? null;

  return (
    <main className="pb-24 max-w-lg mx-auto w-full">
      <Header
        title={product.name}
        subtitle={org ? `Estoque da empresa · ${org.name}` : "Meu estoque"}
        action={canManage && lots !== null ? <StockEntryButton productId={id} unit={product.unit} /> : undefined}
      />
      <div className="px-4 flex flex-col gap-4">
        <Link href={orgId ? "/pro/estoque" : "/produtos"} className="py-1 text-xs text-ocean-400 hover:underline self-start">
          ← {orgId ? "Estoque da empresa" : "Produtos"}
        </Link>

        {lots === null && (
          <p role="status" className="glass p-4 text-sm text-status-warning">
            <span aria-hidden>⚠ </span>Não foi possível carregar os lotes (a migration 019 foi aplicada?).
          </p>
        )}

        <section aria-label="Resumo do estoque" className="glass p-4 flex flex-col gap-1">
          {product.quantity !== null ? (
            <>
              <p className="text-2xl font-bold text-white">
                {qty(product.quantity)} <span className="text-base font-medium text-ocean-300">{product.unit}</span>
              </p>
              <p className={`text-xs ${low ? "text-status-warning" : "text-ocean-400"}`}>
                {low && <span aria-hidden>⚠ </span>}
                {low ? "Estoque baixo · mínimo" : "Mínimo"}: {qty(lowStockThreshold(product))} {product.unit}
                {product.min_quantity == null && " (padrão)"}
              </p>
              {forecast && (
                <p className="text-xs text-ocean-300">
                  <span aria-hidden>⏱ </span>{depletionText(forecast)}: uso médio de {qty(forecast.perWeek)} {forecast.unit} por
                  semana nos últimos {forecast.observedDays} dias. É uma estimativa: não prevê mudanças no uso e conta como
                  “sem uso” os dias em que faltou estoque.
                </p>
              )}
              {open.length > 0 && (
                <p className="text-xs text-ocean-300">
                  {value !== null ? `Valor: ${formatCurrency(value)}` : "Valor: falta o custo de algum lote ou o preço do produto"}
                </p>
              )}
            </>
          ) : (
            <p className="text-sm text-ocean-300">
              Estoque não controlado: as aplicações não debitam quantidade. {canManage && "Registre uma entrada para começar."}
            </p>
          )}
        </section>

        {tracked && lots !== null && (
          <section aria-labelledby="lots-title" className="flex flex-col gap-2">
            <h2 id="lots-title" className="text-xs font-semibold text-ocean-400 uppercase tracking-wider">
              Lotes (na ordem de uso)
            </h2>
            {open.length === 0 ? (
              <div className="glass p-5 text-center">
                <p className="text-sm text-white">Nenhum lote com estoque</p>
                {canManage && <p className="text-xs text-ocean-400 mt-1">Toque em “+ Entrada” quando comprar mais.</p>}
              </div>
            ) : (
              <ul className="flex flex-col gap-2">
                {open.map((lot) => {
                  const status = expiryStatus(lot.expires_at, today);
                  const meta = EXPIRY[status];
                  return (
                    <li key={lot.id} className="glass p-4 flex flex-col gap-1">
                      <p className="flex justify-between gap-2 text-sm">
                        <span className="font-semibold text-white break-words min-w-0">{lot.lot_code ? `Lote ${lot.lot_code}` : "Sem código de lote"}</span>
                        <span className="text-white whitespace-nowrap">{qty(lot.quantity)} {lot.unit}</span>
                      </p>
                      <p className={`text-xs ${meta.className}`}>
                        <span aria-hidden>{meta.icon} </span>{meta.label}
                        {lot.expires_at && ` · ${formatDay(lot.expires_at)}`}
                      </p>
                      <p className="text-[11px] text-ocean-400">
                        Entrou com {qty(lot.initial_quantity)} {lot.unit} em {formatDateTimeBR(lot.created_at)}
                        {lot.unit_cost !== null && ` · ${formatCurrency(lot.unit_cost)}/${lot.unit}`}
                      </p>
                      {canManage && <LotActions lot={lot} expired={status === "expired"} canAdjust={lot.unit === product.unit} />}
                    </li>
                  );
                })}
              </ul>
            )}
            <p className="text-[11px] text-ocean-400">
              As aplicações usam primeiro os lotes que vencem antes; os vencidos ficam por último. Use fisicamente na mesma ordem.
            </p>
            {canManage && empty.some((l) => l.unit === product.unit) && (
              <details className="glass p-4">
                <summary className="text-xs text-ocean-300 cursor-pointer py-1">Lotes zerados ({empty.length})</summary>
                <ul className="flex flex-col divide-y divide-white/5 mt-2">
                  {empty.map((lot) => (
                    <li key={lot.id} className="py-2 text-xs text-ocean-300">
                      {lot.lot_code ? `Lote ${lot.lot_code}` : "Sem código de lote"} · entrou com {qty(lot.initial_quantity)} {lot.unit}
                      <LotActions lot={lot} expired={false} canAdjust={lot.unit === product.unit} />
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </section>
        )}

        {movements.length > 0 && (
          <section aria-labelledby="movements-title" className="flex flex-col gap-2">
            <h2 id="movements-title" className="text-xs font-semibold text-ocean-400 uppercase tracking-wider">
              Últimas movimentações
            </h2>
            <ul className="glass divide-y divide-white/5">
              {movements.map((m) => (
                <li key={m.id} className="px-4 py-2.5 flex justify-between gap-3 text-xs">
                  <span className="text-ocean-300 min-w-0 break-words">
                    {m.reason ?? "Movimentação"}
                    {lotName(m.lot_id) && ` · lote ${lotName(m.lot_id)}`}
                    <span className="block text-[11px] text-ocean-400">
                      {formatDateTimeBR(m.created_at)}
                      {person(m.created_by) && ` · ${person(m.created_by)}`}
                    </span>
                  </span>
                  <span className="text-white whitespace-nowrap">
                    {m.quantity > 0 ? "+" : "−"}{qty(Math.abs(m.quantity))} {m.unit}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {canManage && tracked && lots !== null && <StopTrackingButton productId={id} />}
      </div>
    </main>
  );
}
