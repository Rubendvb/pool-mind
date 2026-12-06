import Link from "next/link";
import { redirect } from "next/navigation";
import { ProHeader } from "@/components/pro/ProHeader";
import { VisitList } from "@/components/pro/VisitList";
import { ScheduleVisitButton } from "@/components/pro/AgendaForms";
import { addDays, dayRange, formatDayLabel, groupByDay, weekStart } from "@/lib/fieldService";
import { getVisits } from "@/lib/supabase/queries";
import { getLabeledPools, forActiveOrg, getProContext, getTechOptions } from "@/lib/supabase/proContext";
import { getTodayBrazil } from "@/lib/utils/date";

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export default async function AgendaPage({ searchParams }: { searchParams: Promise<{ semana?: string; meus?: string }> }) {
  const sp = await searchParams;
  const today = getTodayBrazil();
  const start = weekStart(sp.semana && DAY_RE.test(sp.semana) ? sp.semana : today);
  const onlyMine = sp.meus === "1";
  const { from, to } = dayRange(start, 7);

  // The company's reads start with the company in the cookie, together with getProContext
  const [ctx, data] = await Promise.all([
    getProContext(),
    forActiveOrg((orgId, userId) =>
      Promise.all([
        getVisits(orgId, from, to, onlyMine ? userId : undefined),
        getLabeledPools(orgId),
        getTechOptions(orgId),
      ])
    ),
  ]);
  if (!ctx || !data) redirect("/pro");
  const [visits, pools, techs] = data;
  const techEmail = Object.fromEntries(techs.map((t) => [t.user_id, t.email]));
  const days = groupByDay(visits ?? []);
  const qs = (semana: string, meus = onlyMine) => `/pro/agenda?semana=${semana}${meus ? "&meus=1" : ""}`;

  return (
    <main className="pb-24 max-w-lg mx-auto w-full">
      <ProHeader
        ctx={ctx}
        title="Agenda"
        action={
          <ScheduleVisitButton
            pools={pools.map((p) => ({ id: p.id, name: p.name, group: p.group }))}
            techs={techs}
            defaultDay={start <= today && today < addDays(start, 7) ? today : start}
            currentUserId={ctx.userId}
            isAdmin={ctx.isAdmin}
          />
        }
      />
      <div className="px-4 flex flex-col gap-4">
        <nav aria-label="Semana" className="flex items-center justify-between gap-2">
          <Link href={qs(addDays(start, -7))} className="text-xs text-ocean-300 px-2 py-1 rounded-lg hover:bg-white/5">
            ← Anterior
          </Link>
          <p className="text-sm text-white font-medium" aria-live="polite">
            {formatDayLabel(start)} – {formatDayLabel(addDays(start, 6))}
          </p>
          <Link href={qs(addDays(start, 7))} className="text-xs text-ocean-300 px-2 py-1 rounded-lg hover:bg-white/5">
            Próxima →
          </Link>
        </nav>
        <div className="flex justify-between text-xs">
          <Link href={qs(weekStart(today))} className="text-ocean-400 underline">Esta semana</Link>
          <Link href={qs(start, !onlyMine)} className="text-ocean-400 underline" aria-pressed={onlyMine}>
            {onlyMine ? "Ver toda a equipe" : "Só os meus"}
          </Link>
        </div>

        {visits === null && (
          <p role="status" className="glass p-4 text-sm text-status-warning">
            <span aria-hidden>⚠ </span>Não foi possível carregar a agenda (a migration 018 foi aplicada?).
          </p>
        )}
        {visits !== null && days.length === 0 && (
          <div className="glass p-6 text-center flex flex-col gap-2 items-center">
            <span className="text-3xl" aria-hidden>🗓️</span>
            <p className="text-sm text-white font-medium">Semana sem atendimentos</p>
            {pools.length === 0 ? (
              <Link href="/pro/clientes" className="text-xs text-ocean-300 underline">Cadastre um cliente e a piscina dele primeiro</Link>
            ) : (
              <p className="text-xs text-ocean-400">Use “+ Agendar” para marcar um atendimento.</p>
            )}
          </div>
        )}
        {days.map((d) => (
          <section key={d.day} aria-labelledby={`day-${d.day}`} className="flex flex-col gap-2">
            <h2 id={`day-${d.day}`} className="text-xs font-semibold text-ocean-400 uppercase tracking-wider">
              {formatDayLabel(d.day)}{d.day === today && " · hoje"}
            </h2>
            <VisitList visits={d.visits} pools={pools} techEmail={techEmail} today={today} />
          </section>
        ))}
      </div>
    </main>
  );
}
