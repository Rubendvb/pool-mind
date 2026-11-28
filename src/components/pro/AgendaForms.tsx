"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { cancelVisit, rescheduleVisit, scheduleVisit } from "@/app/(app)/pro/agenda/actions";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { ROLE_LABEL, toLocalInput, type OrgRole } from "@/lib/fieldService";
import { inputClass, labelClass, primaryButton, secondaryButton, selectOptionStyle } from "./styles";

export interface PoolOption {
  id: string;
  name: string;
  /** "Cliente · Imóvel" or null when the pool isn't linked to a property */
  group: string | null;
}

export interface TechOption {
  user_id: string;
  email: string | null;
  role: OrgRole;
}

function TechSelect({ techs, defaultValue, id, lockedTo }: { techs: TechOption[]; defaultValue: string; id: string; lockedTo?: string }) {
  const options = lockedTo ? techs.filter((t) => t.user_id === lockedTo) : techs;
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className={labelClass}>Técnico(a)</label>
      <select id={id} name="technician_id" defaultValue={defaultValue} className={inputClass}>
        <option value="" style={selectOptionStyle}>Sem técnico (qualquer um da equipe)</option>
        {options.map((t) => (
          <option key={t.user_id} value={t.user_id} style={selectOptionStyle}>
            {t.email ?? "Usuário"} · {ROLE_LABEL[t.role]}
          </option>
        ))}
      </select>
    </div>
  );
}

/**
 * Schedules a visit. Pools are grouped by client/property; a technician can
 * only assign the visit to themself (the action re-checks it).
 */
export function ScheduleVisitButton({
  pools,
  techs,
  defaultDay,
  currentUserId,
  isAdmin,
  defaultPoolId,
  label = "+ Agendar",
}: {
  pools: PoolOption[];
  techs: TechOption[];
  defaultDay: string;
  currentUserId: string;
  isAdmin: boolean;
  defaultPoolId?: string;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { toast } = useToast();
  const router = useRouter();

  const groups = new Map<string, PoolOption[]>();
  for (const p of pools) {
    const g = p.group ?? "Sem cliente vinculado";
    groups.set(g, [...(groups.get(g) ?? []), p]);
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPending(true);
    setError(null);
    const result = await scheduleVisit(new FormData(e.currentTarget));
    setPending(false);
    if ("error" in result && result.error) return setError(result.error);
    setOpen(false);
    toast("Atendimento agendado");
    router.refresh();
  }

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} disabled={pools.length === 0} className={`${primaryButton} py-2 text-xs`}>
        {label}
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="Agendar atendimento">
        <form onSubmit={handleSubmit} className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <label htmlFor="visit-pool" className={labelClass}>Piscina <span aria-hidden>*</span></label>
            <select id="visit-pool" name="pool_id" required defaultValue={defaultPoolId ?? ""} className={inputClass}>
              <option value="" disabled style={selectOptionStyle}>Escolha…</option>
              {[...groups.entries()].map(([g, list]) => (
                <optgroup key={g} label={g} style={selectOptionStyle}>
                  {list.map((p) => (
                    <option key={p.id} value={p.id} style={selectOptionStyle}>{p.name}</option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="visit-when" className={labelClass}>Data e hora (horário de Brasília) <span aria-hidden>*</span></label>
            <input id="visit-when" name="scheduled_for" type="datetime-local" required defaultValue={`${defaultDay}T08:00`} className={inputClass} />
          </div>
          <TechSelect
            id="visit-tech"
            techs={techs}
            defaultValue={isAdmin ? "" : currentUserId}
            lockedTo={isAdmin ? undefined : currentUserId}
          />
          <div className="flex flex-col gap-1">
            <label htmlFor="visit-notes" className={labelClass}>Observações</label>
            <textarea id="visit-notes" name="notes" rows={2} maxLength={4000} aria-describedby="visit-notes-hint" className={inputClass} />
            <span id="visit-notes-hint" className="text-[11px] text-status-warning">
              <span aria-hidden>⚠ </span>Aparecem no relatório enviado ao cliente. Não anote códigos de portão nem assuntos internos.
            </span>
          </div>
          {error && <p role="alert" className="text-xs text-status-danger">{error}</p>}
          <button type="submit" disabled={pending} aria-busy={pending} className={primaryButton}>
            {pending ? "Agendando…" : "Agendar atendimento"}
          </button>
        </form>
      </Modal>
    </>
  );
}

/** Admin controls on a visit not started yet: reschedule/reassign and cancel */
export function VisitAdminControls({
  visitId,
  scheduledFor,
  technicianId,
  techs,
  canReschedule,
}: {
  visitId: string;
  scheduledFor: string;
  technicianId: string | null;
  techs: TechOption[];
  canReschedule: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const { toast } = useToast();

  return (
    <div className="flex gap-2">
      {canReschedule && (
        <button type="button" onClick={() => setOpen(true)} className={`${secondaryButton} py-2 text-xs flex-1`}>
          Reagendar / atribuir
        </button>
      )}
      <button
        type="button"
        onClick={() => setConfirmCancel(true)}
        className="py-2 px-3 rounded-xl text-xs font-semibold text-status-danger border border-status-danger/30 hover:bg-status-danger/10"
      >
        Cancelar atendimento
      </button>

      <Modal open={open} onClose={() => setOpen(false)} title="Reagendar atendimento">
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            setError(null);
            startTransition(async () => {
              const result = await rescheduleVisit(visitId, String(fd.get("scheduled_for") ?? ""), String(fd.get("technician_id") ?? "") || null);
              if (result?.error) return setError(result.error);
              setOpen(false);
              toast("Atendimento atualizado");
            });
          }}
        >
          <div className="flex flex-col gap-1">
            <label htmlFor="resched-when" className={labelClass}>Data e hora (horário de Brasília)</label>
            <input id="resched-when" name="scheduled_for" type="datetime-local" required defaultValue={toLocalInput(scheduledFor)} className={inputClass} />
          </div>
          <TechSelect id="resched-tech" techs={techs} defaultValue={technicianId ?? ""} />
          {error && <p role="alert" className="text-xs text-status-danger">{error}</p>}
          <button type="submit" disabled={pending} aria-busy={pending} className={primaryButton}>Salvar</button>
        </form>
      </Modal>

      <Modal open={confirmCancel} onClose={() => setConfirmCancel(false)} title="Cancelar atendimento?">
        <p className="text-sm text-ocean-300">O atendimento sai da agenda do técnico. Medições já feitas continuam na piscina.</p>
        <div className="flex gap-3 justify-end mt-6">
          <button type="button" onClick={() => setConfirmCancel(false)} className="px-4 py-2 rounded-xl text-sm text-ocean-300 hover:bg-white/10">
            Voltar
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                const result = await cancelVisit(visitId);
                setConfirmCancel(false);
                toast(result?.error ?? "Atendimento cancelado", result?.error ? "error" : "success");
              })
            }
            className="px-4 py-2 rounded-xl text-sm font-semibold bg-status-danger/80 hover:bg-status-danger text-white disabled:opacity-50"
          >
            Cancelar atendimento
          </button>
        </div>
      </Modal>
    </div>
  );
}
