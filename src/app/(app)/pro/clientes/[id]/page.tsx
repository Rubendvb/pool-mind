import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ProHeader } from "@/components/pro/ProHeader";
import {
  ArchiveClientButton,
  EditClientButton,
  EditPropertyButton,
  LinkPoolForm,
  NewPropertyButton,
  UnlinkPoolButton,
} from "@/components/pro/CrmForms";
import { whatsappUrl } from "@/lib/fieldService";
import { getClient, getProperties } from "@/lib/supabase/queries";
import { getLabeledPools, forActiveOrg, getProContext } from "@/lib/supabase/proContext";
import { idSchema } from "@/lib/validation/common";

export default async function ClientePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!idSchema.safeParse(id).success) notFound();
  // The client and the company's lists load together with the company (RLS limits all of them)
  const [ctx, client, lists] = await Promise.all([
    getProContext(),
    getClient(id),
    forActiveOrg((orgId) => Promise.all([getProperties(orgId), getLabeledPools(orgId)])),
  ]);
  if (!ctx || !lists) redirect("/pro");
  if (!client || client.organization_id !== ctx.org.id) notFound();

  const [properties, pools] = lists;
  const mine = properties.filter((p) => p.client_id === client.id);
  const unlinked = pools.filter((p) => !p.property_id);

  return (
    <main className="pb-24 max-w-lg mx-auto w-full">
      <ProHeader ctx={ctx} title={client.name} action={ctx.isAdmin ? <EditClientButton client={client} /> : undefined} />
      <div className="px-4 flex flex-col gap-4">
        <Link href="/pro/clientes" className="text-xs text-ocean-400 hover:underline">← Clientes</Link>
        {client.archived_at && (
          <p role="status" className="glass p-3 text-xs text-status-warning"><span aria-hidden>🗄 </span>Cliente arquivado</p>
        )}

        <section className="glass p-4 flex flex-col gap-2 text-sm" aria-label="Contato">
          {client.phone && (
            <p className="flex items-center justify-between gap-2">
              <span className="text-white">{client.phone}</span>
              <a
                href={whatsappUrl(`Olá, ${client.name}!`, client.phone)}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs text-status-ok border border-status-ok/40 rounded-lg px-2 py-1 hover:bg-status-ok/10"
              >
                WhatsApp
              </a>
            </p>
          )}
          {client.email && <p className="text-white break-all">{client.email}</p>}
          {client.document && <p className="text-ocean-300 text-xs">CPF/CNPJ: {client.document}</p>}
          {client.notes && <p className="text-ocean-300 text-xs whitespace-pre-line">{client.notes}</p>}
          {!client.phone && !client.email && !client.notes && <p className="text-xs text-ocean-400">Sem dados de contato.</p>}
        </section>

        <section aria-labelledby="properties-title" className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <h2 id="properties-title" className="text-xs font-semibold text-ocean-400 uppercase tracking-wider">Imóveis e piscinas</h2>
            {ctx.isAdmin && <NewPropertyButton clientId={client.id} />}
          </div>
          {mine.length === 0 ? (
            <div className="glass p-5 text-center">
              <p className="text-sm text-white">Nenhum imóvel</p>
              <p className="text-xs text-ocean-400 mt-1">Cadastre o imóvel (endereço) e depois a piscina dele.</p>
            </div>
          ) : (
            mine.map((prop) => {
              const propPools = pools.filter((p) => p.property_id === prop.id);
              return (
                <article key={prop.id} className="glass p-4 flex flex-col gap-3" aria-labelledby={`prop-${prop.id}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 id={`prop-${prop.id}`} className="text-sm font-semibold text-white">{prop.label}</h3>
                      {prop.address && <p className="text-xs text-ocean-300 whitespace-pre-line">{prop.address}</p>}
                      {prop.notes && <p className="text-[11px] text-ocean-400 mt-1 whitespace-pre-line">{prop.notes}</p>}
                    </div>
                    {ctx.isAdmin && <EditPropertyButton property={prop} />}
                  </div>
                  {propPools.length > 0 && (
                    <ul className="flex flex-col divide-y divide-white/5">
                      {propPools.map((p) => (
                        <li key={p.id} className="py-2 flex items-center justify-between gap-2">
                          <Link href={`/piscinas/${p.id}`} className="text-sm text-ocean-200 hover:underline">
                            {p.name} <span className="text-[11px] text-ocean-400">· {p.volume.toLocaleString("pt-BR")} L</span>
                          </Link>
                          {ctx.isAdmin && <UnlinkPoolButton poolId={p.id} />}
                        </li>
                      ))}
                    </ul>
                  )}
                  {ctx.isAdmin && (
                    <div className="flex flex-col gap-2">
                      <Link
                        href={`/piscinas/nova?imovel=${prop.id}`}
                        className="text-xs text-center py-2 rounded-xl border border-white/15 text-ocean-200 hover:bg-white/5"
                      >
                        + Cadastrar piscina neste imóvel
                      </Link>
                      <LinkPoolForm propertyId={prop.id} pools={unlinked.map((p) => ({ id: p.id, name: p.name }))} />
                    </div>
                  )}
                </article>
              );
            })
          )}
        </section>

        {/* Link only: this page is stored offline on the device, money is not */}
        {ctx.isAdmin && (
          <Link href={`/pro/financeiro/clientes/${client.id}`} className="glass p-4 text-sm text-ocean-200 hover:bg-white/5">
            Contratos e orçamentos <span aria-hidden>›</span>
          </Link>
        )}

        <p className="text-[11px] text-ocean-400/80">
          Para o cliente acompanhar a piscina pelo app, abra a piscina → Compartilhar → “Só leitura”.
        </p>
        {ctx.isAdmin && (
          <div className="self-center">
            <ArchiveClientButton clientId={client.id} archived={!!client.archived_at} />
          </div>
        )}
      </div>
    </main>
  );
}
