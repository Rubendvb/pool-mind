import { notFound } from "next/navigation";
import Link from "next/link";
import { Header } from "@/components/layout/Header";
import { InviteCreator } from "@/components/sharing/InviteCreator";
import { MemberControls, RevokeInvitationButton } from "@/components/sharing/MemberActions";
import { getPendingInvitations, getPoolAccess, getPoolMembers, getPools } from "@/lib/supabase/queries";
import { ACCESS_LABEL, canManage, PERMISSION_LABEL } from "@/lib/sharing";
import { formatDateTimeBR } from "@/lib/utils/date";

export default async function CompartilharPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // Starts with the id from the URL, all at once (404 when the pool isn't visible).
  // Pending invitations are visible to managers only (RLS): the list is shown to them only
  const [pools, access, members, pending] = await Promise.all([
    getPools(),
    getPoolAccess(id),
    getPoolMembers(id),
    getPendingInvitations(id),
  ]);
  const pool = pools.find((p) => p.id === id);
  if (!pool) notFound();

  const manager = canManage(access);
  const invitations = manager ? pending : [];

  return (
    <main className="pb-24 max-w-lg mx-auto w-full">
      <Header
        title="Compartilhar"
        subtitle={<Link href={`/piscinas/${pool.id}`} className="hover:underline">← {pool.name}</Link>}
      />
      <div className="px-4 flex flex-col gap-4">
        {!manager && (
          <p role="status" className="glass p-4 text-sm text-ocean-300">
            Só quem administra a piscina convida ou remove pessoas.
          </p>
        )}

        {manager && <InviteCreator poolId={pool.id} poolName={pool.name} />}

        <section className="glass p-4 flex flex-col gap-3" aria-labelledby="members-title">
          <h2 id="members-title" className="text-sm font-semibold text-white">Quem tem acesso</h2>
          {members.length === 0 ? (
            <p className="text-xs text-ocean-400">Não foi possível carregar a lista (a migration 017 foi aplicada?).</p>
          ) : (
            <ul className="flex flex-col divide-y divide-white/5">
              {members.map((m) => (
                <li key={m.user_id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm text-white truncate">{m.email ?? "Usuário"}</p>
                    <p className="text-[11px] text-ocean-400">
                      {ACCESS_LABEL[m.access]}
                      {m.via === "organization" ? " · dono(a)" : " · convidado(a)"}
                    </p>
                  </div>
                  {manager && m.via === "share" && m.access !== "manage" && (
                    <MemberControls poolId={pool.id} memberId={m.user_id} email={m.email ?? "esta pessoa"} permission={m.access} />
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        {manager && invitations.length > 0 && (
          <section className="glass p-4 flex flex-col gap-3" aria-labelledby="pending-title">
            <h2 id="pending-title" className="text-sm font-semibold text-white">Convites pendentes</h2>
            <ul className="flex flex-col divide-y divide-white/5">
              {invitations.map((i) => (
                <li key={i.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm text-white">{PERMISSION_LABEL[i.permission]}</p>
                    <p className="text-[11px] text-ocean-400">
                      Criado em {formatDateTimeBR(i.created_at)} · expira em {formatDateTimeBR(i.expires_at)}
                    </p>
                  </div>
                  <RevokeInvitationButton poolId={pool.id} invitationId={i.id} />
                </li>
              ))}
            </ul>
          </section>
        )}

        <p className="text-[11px] text-ocean-400/70 leading-snug">
          Cada pessoa usa o próprio estoque de produtos e as próprias tarefas. Medições, planos de tratamento e
          equipamentos da piscina são compartilhados.
        </p>
      </div>
    </main>
  );
}
