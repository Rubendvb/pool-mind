import { Header } from "@/components/layout/Header";
import { PoolForm } from "@/components/pools/PoolForm";
import { getClient, getProperty } from "@/lib/supabase/queries";
import { idSchema } from "@/lib/validation/common";

// ?imovel=<property id> (Fase 13): the pool is created in the property's
// company and linked to it; RLS returns the property only to its staff.
export default async function NovaPiscinaPage({ searchParams }: { searchParams: Promise<{ imovel?: string }> }) {
  const { imovel } = await searchParams;
  const property = imovel && idSchema.safeParse(imovel).success ? await getProperty(imovel) : null;
  const client = property ? await getClient(property.client_id) : null;

  return (
    <main className="pb-24 max-w-lg mx-auto w-full">
      <Header
        title="Nova piscina"
        subtitle={
          property
            ? `${client?.name ?? "Cliente"} · ${property.label}`
            : "Ela passa a ser a piscina ativa ao salvar"
        }
      />
      <div className="px-4">
        <div className="glass-strong p-5">
          {property ? (
            <PoolForm
              redirectTo={`/pro/clientes/${property.client_id}`}
              organizationId={property.organization_id}
              propertyId={property.id}
            />
          ) : (
            <PoolForm redirectTo="/" />
          )}
        </div>
      </div>
    </main>
  );
}
