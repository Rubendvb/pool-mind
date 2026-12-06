import { redirect } from "next/navigation";
import { ProHeader } from "@/components/pro/ProHeader";
import { TeamInviteCreator } from "@/components/pro/TeamInviteCreator";
import { LeaveCompanyButton, MemberRoleControls, RenameCompanyForm, RevokeTeamInvitationButton } from "@/components/pro/TeamControls";
import { ROLE_LABEL } from "@/lib/fieldService";
import { getPendingTeamInvitations, getTeam } from "@/lib/supabase/queries";
import { forActiveOrg, getProContext } from "@/lib/supabase/proContext";
import { formatDateTimeBR } from "@/lib/utils/date";

export default async function EquipePage() {
  // The company's reads start with the company in the cookie, together with getProContext.
  // Pending invitations: visible to admins only (RLS), and shown to them only
  const [ctx, data] = await Promise.all([
    getProContext(),
    forActiveOrg((orgId) => Promise.all([getTeam(orgId), getPendingTeamInvitations(orgId)])),
  ]);
  if (!ctx || !data) redirect("/pro");
  const isOwner = ctx.org.role === "owner";
  const [team, pending] = data;
  const invitations = ctx.isAdmin ? pending : [];

  return (
    <main className="pb-24 max-w-lg mx-auto w-full">
      <ProHeader ctx={ctx} title="Equipe" />
      <div className="px-4 flex flex-col gap-4">
        {ctx.isAdmin && (
          <section className="glass p-4">
            <RenameCompanyForm orgId={ctx.org.id} name={ctx.org.name} />
          </section>
        )}

        <section className="glass p-4 flex flex-col gap-3" aria-labelledby="team-title">
          <h2 id="team-title" className="text-sm font-semibold text-white">Pessoas ({team.length})</h2>
          {team.length === 0 ? (
            <p className="text-xs text-ocean-400">Não foi possível carregar a equipe (a migration 018 foi aplicada?).</p>
          ) : (
            <ul className="flex flex-col divide-y divide-white/5">
              {team.map((m) => {
                const self = m.user_id === ctx.userId;
                const editable = m.role === "admin" || m.role === "technician";
                return (
                  <li key={m.user_id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm text-white truncate">{m.email ?? "Usuário"}{self && " (você)"}</p>
                      <p className="text-[11px] text-ocean-400">{ROLE_LABEL[m.role]}</p>
                    </div>
                    {!self && editable && (isOwner || (ctx.org.role === "admin" && m.role === "technician")) && (
                      <MemberRoleControls
                        orgId={ctx.org.id}
                        userId={m.user_id}
                        email={m.email ?? "esta pessoa"}
                        role={m.role as "admin" | "technician"}
                        canChangeRole={isOwner}
                        canRemove
                      />
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {ctx.isAdmin && <TeamInviteCreator orgId={ctx.org.id} orgName={ctx.org.name} canInviteAdmin={isOwner} />}

        {invitations.length > 0 && (
          <section className="glass p-4 flex flex-col gap-3" aria-labelledby="team-pending-title">
            <h2 id="team-pending-title" className="text-sm font-semibold text-white">Convites pendentes</h2>
            <ul className="flex flex-col divide-y divide-white/5">
              {invitations.map((i) => (
                <li key={i.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm text-white">{ROLE_LABEL[i.role]}</p>
                    <p className="text-[11px] text-ocean-400">Expira em {formatDateTimeBR(i.expires_at)}</p>
                  </div>
                  <RevokeTeamInvitationButton orgId={ctx.org.id} invitationId={i.id} />
                </li>
              ))}
            </ul>
          </section>
        )}

        {!isOwner && <LeaveCompanyButton orgId={ctx.org.id} userId={ctx.userId} orgName={ctx.org.name} />}
      </div>
    </main>
  );
}
