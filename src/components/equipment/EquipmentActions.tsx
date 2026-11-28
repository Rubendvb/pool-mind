"use client";
import { useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import {
  addMaintenanceLog,
  addPressureLog,
  addRuntimeLog,
  createEquipmentTask,
  deleteEquipment,
  deleteEquipmentLog,
  type EquipmentLogType,
} from "@/app/(app)/piscinas/[id]/equipamentos/actions";
import {
  MAINTENANCE_KIND_LABEL,
  TASK_PRESETS,
  type MaintenanceKind,
  type TaskPresetKey,
} from "@/lib/equipment/catalog";
import { Field, FormError, inputCls, localDateTimeToIso, optionCls, selectCls, submitCls } from "./fields";

const smallBtn =
  "glass px-3 py-1.5 text-xs font-semibold text-ocean-300 hover:text-white transition-colors rounded-lg";

type ActionResult = { error?: string } | void | undefined;

/** Button + modal with a small form; closes and toasts on success. */
function LogModal({
  buttonLabel,
  title,
  successMessage,
  submit,
  children,
}: {
  buttonLabel: string;
  title: string;
  successMessage: string;
  submit: (fd: FormData) => Promise<ActionResult>;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { toast } = useToast();

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending) return;
    setPending(true);
    setError(null);
    const result = await submit(new FormData(e.currentTarget));
    setPending(false);
    if (result?.error) {
      setError(result.error);
      return;
    }
    setOpen(false);
    toast(successMessage);
  }

  return (
    <>
      <button type="button" onClick={() => { setError(null); setOpen(true); }} className={smallBtn}>
        {buttonLabel}
      </button>
      <Modal open={open} onClose={() => { if (!pending) setOpen(false); }} title={title}>
        <form onSubmit={handleSubmit} className="flex flex-col gap-3">
          {children}
          <FormError error={error} />
          <button type="submit" disabled={pending} aria-busy={pending} className={submitCls}>
            {pending ? "Salvando..." : "Registrar"}
          </button>
        </form>
      </Modal>
    </>
  );
}

function WhenField({ id, name, label }: { id: string; name: string; label: string }) {
  return (
    <Field label={label} htmlFor={id} hint="Em branco = agora.">
      <input id={id} name={name} type="datetime-local" className={inputCls} />
    </Field>
  );
}

function NotesField({ id }: { id: string }) {
  return (
    <Field label="Observações (opcional)" htmlFor={id}>
      <input id={id} name="notes" maxLength={300} className={inputCls} />
    </Field>
  );
}

export function PressureLogButton({ equipmentId }: { equipmentId: string }) {
  const id = (n: string) => `pressure-${equipmentId}-${n}`;
  return (
    <LogModal
      buttonLabel="Registrar pressão"
      title="Pressão do filtro"
      successMessage="Pressão registrada!"
      submit={(fd) => {
        localDateTimeToIso(fd, "measured_at");
        return addPressureLog(equipmentId, fd);
      }}
    >
      <p className="text-xs text-ocean-400 leading-snug">Leia o manômetro com a bomba ligada e a válvula em Filtrar.</p>
      <div className="grid grid-cols-[1fr_auto] gap-3 items-end">
        <Field label="Pressão" htmlFor={id("value")}>
          <input id={id("value")} name="pressure" type="number" inputMode="decimal" step="0.01" min="0" required className={inputCls} />
        </Field>
        <select name="pressure_unit" defaultValue="kgf" aria-label="Unidade da pressão" className={`${selectCls} w-auto`}>
          <option value="kgf" className={optionCls}>kgf/cm²</option>
          <option value="bar" className={optionCls}>bar</option>
          <option value="psi" className={optionCls}>psi</option>
        </select>
      </div>
      <WhenField id={id("when")} name="measured_at" label="Quando" />
      <NotesField id={id("notes")} />
    </LogModal>
  );
}

export function MaintenanceLogButton({ equipmentId, kinds }: { equipmentId: string; kinds: MaintenanceKind[] }) {
  const id = (n: string) => `maint-${equipmentId}-${n}`;
  return (
    <LogModal
      buttonLabel="Registrar manutenção"
      title="Manutenção"
      successMessage="Manutenção registrada!"
      submit={(fd) => {
        localDateTimeToIso(fd, "performed_at");
        return addMaintenanceLog(equipmentId, fd);
      }}
    >
      <Field label="O que foi feito" htmlFor={id("kind")}>
        <select id={id("kind")} name="kind" defaultValue={kinds[0]} className={selectCls}>
          {kinds.map((k) => (
            <option key={k} value={k} className={optionCls}>
              {MAINTENANCE_KIND_LABEL[k]}
            </option>
          ))}
        </select>
      </Field>
      <WhenField id={id("when")} name="performed_at" label="Quando" />
      <NotesField id={id("notes")} />
    </LogModal>
  );
}

export function RuntimeLogButton({ equipmentId, today }: { equipmentId: string; today: string }) {
  const id = (n: string) => `runtime-${equipmentId}-${n}`;
  return (
    <LogModal
      buttonLabel="Registrar horas"
      title="Horas de funcionamento"
      successMessage="Horas registradas!"
      submit={(fd) => addRuntimeLog(equipmentId, fd)}
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label="Dia" htmlFor={id("date")}>
          <input id={id("date")} name="run_date" type="date" defaultValue={today} max={today} required className={inputCls} />
        </Field>
        <Field label="Horas ligada" htmlFor={id("hours")}>
          <input id={id("hours")} name="hours" type="number" inputMode="decimal" step="0.25" min="0.25" max="24" required className={inputCls} />
        </Field>
      </div>
      <NotesField id={id("notes")} />
    </LogModal>
  );
}

/** Two-tap delete for a log entry (no browser confirm dialog) */
export function DeleteLogButton({ type, logId }: { type: EquipmentLogType; logId: string }) {
  const [armed, setArmed] = useState(false);
  const [pending, setPending] = useState(false);
  const { toast } = useToast();

  async function handleClick() {
    if (!armed) {
      setArmed(true);
      setTimeout(() => setArmed(false), 4000);
      return;
    }
    setPending(true);
    const result = await deleteEquipmentLog(type, logId);
    setPending(false);
    setArmed(false);
    toast(result?.error ?? "Registro excluído", result?.error ? "error" : undefined);
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={pending}
      aria-label={armed ? "Confirmar exclusão do registro" : "Excluir registro"}
      className={`text-[11px] px-1.5 rounded transition-colors ${armed ? "text-status-danger font-semibold" : "text-ocean-400/60 hover:text-status-danger"}`}
    >
      {armed ? "Excluir?" : "✕"}
    </button>
  );
}

export function DeleteEquipmentButton({ equipmentId, name }: { equipmentId: string; name: string }) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { toast } = useToast();

  async function handleConfirm() {
    if (pending) return;
    setPending(true);
    setError(null);
    const result = await deleteEquipment(equipmentId);
    setPending(false);
    if (result?.error) {
      setError(result.error);
      return;
    }
    setOpen(false);
    toast("Equipamento excluído");
  }

  return (
    <>
      <button type="button" onClick={() => { setError(null); setOpen(true); }} className={`${smallBtn} text-status-danger/80 hover:text-status-danger`}>
        Excluir
      </button>
      <Modal open={open} onClose={() => { if (!pending) setOpen(false); }} title="Excluir equipamento?">
        <p className="text-sm text-ocean-300">
          Isso apaga <strong className="text-white">{name}</strong> e todos os registros de pressão, manutenção e horas dele.
        </p>
        <FormError error={error} />
        <div className="grid grid-cols-2 gap-3 mt-4">
          <button type="button" onClick={() => setOpen(false)} disabled={pending} className="glass py-3 rounded-xl text-sm font-semibold text-ocean-300">
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={pending}
            aria-busy={pending}
            className="py-3 rounded-xl text-sm font-semibold text-white bg-status-danger/80 hover:bg-status-danger disabled:opacity-50"
          >
            {pending ? "Excluindo..." : "Excluir"}
          </button>
        </div>
      </Modal>
    </>
  );
}

export function EquipmentTaskButton({
  equipmentId,
  equipmentName,
  poolName,
  preset,
}: {
  equipmentId: string;
  equipmentName: string;
  poolName: string;
  preset: TaskPresetKey;
}) {
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);
  const { toast } = useToast();
  const p = TASK_PRESETS[preset];

  async function handleClick() {
    if (pending || done) return;
    setPending(true);
    const result = await createEquipmentTask(equipmentId, preset);
    setPending(false);
    if (result?.error) {
      toast(result.error, "error");
      return;
    }
    setDone(true);
    toast("Tarefa criada em Tarefas!");
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={pending || done}
      className="text-left text-xs text-ocean-300 hover:text-white disabled:opacity-60 flex items-center gap-2"
    >
      <span aria-hidden>{done ? "✓" : "+"}</span>
      <span>
        {p.title(`${equipmentName} · ${poolName}`)} <span className="text-ocean-400">· {p.frequency}</span>
      </span>
    </button>
  );
}
