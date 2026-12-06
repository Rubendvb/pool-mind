import { redirect } from "next/navigation";
import { ProHeader } from "@/components/pro/ProHeader";
import { ProductFormButton } from "@/components/products/ProductFormButton";
import { ProductList, stockAlerts } from "@/components/products/ProductList";
import { ShoppingListButton } from "@/components/products/ShoppingListButton";
import { forecastAll } from "@/lib/intelligence";
import { getCompanyProducts, getConsumption, getOpenLots } from "@/lib/supabase/queries";
import { forActiveOrg, getProContext } from "@/lib/supabase/proContext";

export default async function EstoqueEmpresaPage() {
  // Only the products depend on the company: everything starts together with getProContext
  const [ctx, products, openLots, consumption] = await Promise.all([
    getProContext(),
    forActiveOrg((orgId) => getCompanyProducts(orgId)),
    getOpenLots(),
    getConsumption(),
  ]);
  if (!ctx || !products) redirect("/pro");
  const lots = openLots ?? [];
  const alerts = stockAlerts(products, lots);

  return (
    <main className="pb-24 max-w-lg mx-auto w-full">
      <ProHeader
        ctx={ctx}
        title="Estoque"
        action={ctx.isAdmin && openLots !== null ? <ProductFormButton orgId={ctx.org.id} /> : undefined}
      />
      <div className="px-4 flex flex-col gap-3">
        {openLots === null ? (
          <p role="status" className="glass p-4 text-sm text-status-warning">
            <span aria-hidden>⚠ </span>Não foi possível carregar o estoque (a migration 019 foi aplicada?).
          </p>
        ) : products.length === 0 ? (
          <div className="glass p-6 text-center flex flex-col gap-2 items-center">
            <span className="text-3xl" aria-hidden>📦</span>
            <p className="text-sm text-white font-medium">Nenhum produto da empresa</p>
            <p className="text-xs text-ocean-400">
              {ctx.isAdmin
                ? "Depois de cadastrar o primeiro, a equipe passa a usar os produtos da empresa nas piscinas dos clientes. Até lá, cada pessoa usa os próprios."
                : "Quem administra a empresa cadastra os produtos. Até lá, você usa os seus."}
            </p>
            {ctx.isAdmin && <ProductFormButton orgId={ctx.org.id} />}
          </div>
        ) : (
          <>
            <div className="self-end">
              <ShoppingListButton lowStock={alerts.lowStock} expiringSoon={alerts.expiringSoon} />
            </div>
            <ProductList
              products={products}
              lots={lots}
              alerts={alerts}
              forecasts={forecastAll(products, consumption, new Date())}
              canManage={ctx.isAdmin}
            />
            <p className="text-xs text-ocean-400 text-center py-2">
              Nas piscinas da empresa, as doses e o plano de tratamento usam só estes produtos (os ativos).
            </p>
          </>
        )}
      </div>
    </main>
  );
}
