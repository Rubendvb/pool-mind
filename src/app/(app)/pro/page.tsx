import Link from "next/link";
import { Header } from "@/components/layout/Header";
import { CreateCompanyForm } from "@/components/pro/CreateCompanyForm";
import { OfflinePrep } from "@/components/pro/OfflinePrep";
import { ProHeader } from "@/components/pro/ProHeader";
import { VisitList } from "@/components/pro/VisitList";
import { ScheduleVisitButton } from "@/components/pro/AgendaForms";
import { dayRange, startOfDay } from "@/lib/fieldService";
import { getOverdueVisits, getVisits } from "@/lib/supabase/queries";
import { getLabeledPools, forActiveOrg, getProContext, getTechOptions } from "@/lib/supabase/proContext";
import { getTodayBrazil } from "@/lib/utils/date";

export default async function ProPage() {
  const today = getTodayBrazil();
  const { from, to } = dayRange(today);
  // The company's reads start with the company in the cookie, together with
  // getProContext. Both overdue lists are asked for: the role (admin sees every
  // visit, a technician only theirs) is only known once the context arrives
  const [ctx, data] = await Promise.all([
    getProContext(),
    forActiveOrg((orgId, userId) =>
      Promise.all([
        getVisits(orgId, from, to),
        getOverdueVisits(orgId, startOfDay(today)),
        getOverdueVisits(orgId, startOfDay(today), userId),
        getLabeledPools(orgId),
        getTechOptions(orgId),
      ])
    ),
  ]);

  if (!ctx || !data) {
    return (
      <main className="pb-24 max-w-lg mx-auto w-full">
        <Header title="Profissional" subtitle="Atendimento de piscinas de clientes" />
        <div className="px-4 flex flex-col gap-4">
          <CreateCompanyForm />
          <p className="text-xs text-ocean-400 text-center">
            Recebeu um convite para a equipe de uma empresa? Abra o link do convite.
          </p>
        </div>
      </main>
    );
  }

  // Technicians see their own day plus unassigned visits; admins see everyone's
  const [visitsToday, overdueAll, overdueMine, pools, techs] = data;
  const overdue = ctx.isAdmin ? overdueAll : overdueMine;
  const visible = (visitsToday ?? []).filter((v) => ctx.isAdmin || v.technician_id === ctx.userId || v.technician_id === null);
  const techEmail = Object.fromEntries(techs.map((t) => [t.user_id, t.email]));

  return (
    <main className="pb-24 max-w-lg mx-auto w-full">
      <ProHeader
        ctx={ctx}
        title="Hoje"
        action={
          <ScheduleVisitButton
            pools={pools.map((p) => ({ id: p.id, name: p.name, group: p.group }))}
            techs={techs}
            defaultDay={today}
            currentUserId={ctx.userId}
            isAdmin={ctx.isAdmin}
          />
        }
      />
      <div className="px-4 flex flex-col gap-4">
        {visitsToday === null && (
          <p role="status" className="glass p-4 text-sm text-status-warning">
            <span aria-hidden>⚠ </span>Não foi possível carregar a agenda (a migration 018 foi aplicada?).
          </p>
        )}

        <section aria-labelledby="today-title" className="flex flex-col gap-2">
          <h2 id="today-title" className="text-xs font-semibold text-ocean-400 uppercase tracking-wider">
            Atendimentos de hoje {ctx.isAdmin ? "(equipe)" : "(seus e sem técnico)"}
          </h2>
          {visible.length === 0 ? (
            <div className="glass p-6 text-center flex flex-col gap-2 items-center">
              <span className="text-3xl" aria-hidden>🗓️</span>
              <p className="text-sm text-white font-medium">Nenhum atendimento hoje</p>
              {pools.length === 0 ? (
                <Link href="/pro/clientes" className="text-xs text-ocean-300 underline">Cadastre um cliente e a piscina dele</Link>
              ) : (
                <Link href="/pro/agenda" className="text-xs text-ocean-300 underline">Ver a agenda da semana</Link>
              )}
            </div>
          ) : (
            <VisitList visits={visible} pools={pools} techEmail={techEmail} today={today} />
          )}
        </section>

        {overdue.length > 0 && (
          <section aria-labelledby="overdue-title" className="flex flex-col gap-2">
            <h2 id="overdue-title" className="text-xs font-semibold text-status-danger uppercase tracking-wider">
              <span aria-hidden>⚠ </span>Atrasados ({overdue.length})
            </h2>
            <VisitList visits={overdue} pools={pools} techEmail={techEmail} today={today} showDay />
          </section>
        )}

        <OfflinePrep urls={visible.filter((v) => v.status !== "done" && v.status !== "cancelled").map((v) => `/pro/atendimentos/${v.id}`)} />
      </div>
    </main>
  );
}
