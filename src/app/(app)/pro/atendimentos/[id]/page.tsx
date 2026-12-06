import Link from "next/link";
import { notFound } from "next/navigation";
import { Header } from "@/components/layout/Header";
import { VisitAdminControls } from "@/components/pro/AgendaForms";
import { VisitReportPanel } from "@/components/pro/VisitReportPanel";
import { VisitRunner } from "@/components/pro/VisitRunner";
import { VisitStatusBadge } from "@/components/pro/VisitStatusBadge";
import { dayKey, formatDayLabel, formatTimeBR, isOverdue, isOrgAdmin, isStaff, ROLE_LABEL } from "@/lib/fieldService";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUser } from "@/lib/supabase/user";
import { getMyOrganizations, getVisit, getVisitApplications } from "@/lib/supabase/queries";
import { getLabeledPools, getTechOptions } from "@/lib/supabase/proContext";
import { getTodayBrazil } from "@/lib/utils/date";
import { idSchema } from "@/lib/validation/common";

export default async function AtendimentoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!idSchema.safeParse(id).success) notFound();
  const supabase = await createClient();
  // The visit, the user's companies and the visit's products load together
  const [visit, user, orgs, applications] = await Promise.all([
    getVisit(id),
    getCurrentUser(),
    getMyOrganizations(),
    getVisitApplications(id),
  ]);
  if (!visit) notFound();

  const membership = orgs.find((o) => o.id === visit.organization_id);
  const role = membership?.role ?? null;
  const staff = isStaff(role);
  const admin = isOrgAdmin(role);

  const measurementIds = [visit.before_measurement_id, visit.after_measurement_id].filter((x): x is string => !!x);
  const [pools, techs, { data: measurements }] = await Promise.all([
    staff ? getLabeledPools(visit.organization_id) : Promise.resolve([]),
    staff ? getTechOptions(visit.organization_id) : Promise.resolve([]),
    measurementIds.length
      ? supabase.from("measurements").select("id, ph, chlorine, alkalinity").in("id", measurementIds)
      : Promise.resolve({ data: [] as { id: string; ph: number; chlorine: number; alkalinity: number }[] }),
  ]);
  const pool = pools.find((p) => p.id === visit.pool_id);
  const { data: poolRow } = pool ? { data: null } : await supabase.from("pools").select("name").eq("id", visit.pool_id).maybeSingle();
  const tech = techs.find((t) => t.user_id === visit.technician_id);
  const reading = (mid: string | null) => {
    const m = measurements?.find((x) => x.id === mid);
    return m ? { ph: m.ph, chlorine: m.chlorine, alkalinity: m.alkalinity } : null;
  };
  const canExecute = staff && (admin || visit.technician_id === null || visit.technician_id === user?.id);
  const today = getTodayBrazil();

  return (
    <main className="pb-24 max-w-lg mx-auto w-full">
      <Header
        title={pool?.name ?? poolRow?.name ?? "Atendimento"}
        subtitle={
          <span>
            {formatDayLabel(dayKey(visit.scheduled_for))}, {formatTimeBR(visit.scheduled_for)}
            {pool?.group ? ` · ${pool.group}` : ""}
          </span>
        }
        action={<VisitStatusBadge status={visit.status} overdue={isOverdue(visit, today)} />}
      />
      <div className="px-4 flex flex-col gap-4">
        {staff && <Link href="/pro/agenda" className="text-xs text-ocean-400 hover:underline">← Agenda</Link>}

        <section className="glass p-4 text-xs text-ocean-300 flex flex-col gap-1" aria-label="Detalhes">
          {staff && <p>
            Técnico(a): <span className="text-white">{tech ? `${tech.email ?? "Usuário"} · ${ROLE_LABEL[tech.role]}` : "sem técnico (quem fizer o check-in assume)"}</span>
          </p>}
          {visit.notes && visit.status === "scheduled" && <p className="whitespace-pre-line">Obs.: {visit.notes}</p>}
          <Link href={`/piscinas/${visit.pool_id}`} className="text-ocean-200 underline self-start">Ver a piscina</Link>
        </section>

        {visit.status === "cancelled" ? (
          <p role="status" className="glass p-4 text-sm text-ocean-300"><span aria-hidden>✖ </span>Atendimento cancelado.</p>
        ) : (
          <VisitRunner
            visitId={visit.id}
            poolId={visit.pool_id}
            canExecute={canExecute}
            isStaff={staff}
            initial={{
              status: visit.status,
              check_in_at: visit.check_in_at,
              check_out_at: visit.check_out_at,
              before_measurement_id: visit.before_measurement_id,
              after_measurement_id: visit.after_measurement_id,
              checklist: visit.checklist,
              notes: visit.notes,
            }}
            readings={{ before: reading(visit.before_measurement_id), after: reading(visit.after_measurement_id) }}
            applications={applications}
          />
        )}

        {visit.status === "done" && staff && <VisitReportPanel visitId={visit.id} generatedAt={visit.report_generated_at} />}

        {/* Link only: this page is stored offline on the device, money is not */}
        {visit.status === "done" && admin && (
          <Link href={`/pro/financeiro/atendimentos/${visit.id}`} className="glass p-4 text-sm text-ocean-200 hover:bg-white/5">
            Preço e custos do atendimento <span aria-hidden>›</span>
          </Link>
        )}

        {admin && (visit.status === "scheduled" || visit.status === "in_progress") && (
          <VisitAdminControls
            visitId={visit.id}
            scheduledFor={visit.scheduled_for}
            technicianId={visit.technician_id}
            techs={techs}
            canReschedule={visit.status === "scheduled"}
          />
        )}
      </div>
    </main>
  );
}
