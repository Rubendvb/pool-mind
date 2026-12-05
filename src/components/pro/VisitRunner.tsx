"use client";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { setActivePool } from "@/app/(app)/piscinas/actions";
import { useToast } from "@/components/ui/Toast";
import {
  applySyncResults,
  applyVisitEvent,
  CHECKLIST_ITEMS,
  compactQueue,
  formatTimeBR,
  projectVisit,
  type ChecklistKey,
  type SyncResult,
  type VisitEvent,
  type VisitState,
} from "@/lib/fieldService";
import { cachePages } from "@/lib/offline/cache";
import { enqueueVisitEvent, getQueuedVisitEvents, isQueueSupported, removeVisitEvents } from "@/lib/offline/visitQueue";
import { visitEventSchema } from "@/lib/validation/schemas";
import { inputClass, labelClass, primaryButton, secondaryButton } from "./styles";

export interface ReadingSummary {
  ph: number;
  chlorine: number;
  alkalinity: number;
}

interface Props {
  visitId: string;
  poolId: string;
  initial: VisitState;
  /** The user may execute this visit (staff, and theirs/unassigned or admin) */
  canExecute: boolean;
  /** Company staff (a customer with a read share only follows the visit) */
  isStaff: boolean;
  readings: { before: ReadingSummary | null; after: ReadingSummary | null };
  applications: { product_name: string; quantity_used: number; unit: string; applied_at: string }[];
}

const RETRY_MS = 30_000;

function subscribeOnline(cb: () => void) {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
}

type SyncStatus = "idle" | "syncing" | "offline" | "auth" | "error";

/**
 * Executes a visit on the device: check-in → arrival reading → plan/products
 * (online) → checklist/notes → departure reading → check-out. Every step is an
 * event queued in IndexedDB and synced to /api/v1/service-visits/[id]/sync, so
 * the whole flow works without connection and syncs when it comes back.
 */
export function VisitRunner({ visitId, poolId, initial, canExecute, isStaff, readings, applications }: Props) {
  const router = useRouter();
  const { toast } = useToast();
  // State returned by the last sync; a fresh server render (router.refresh)
  // brings a new `initial`, which then wins
  const [synced, setSynced] = useState<{ base: VisitState; state: VisitState } | null>(null);
  const server = synced && synced.base === initial ? synced.state : initial;
  const setServer = useCallback((state: VisitState) => setSynced({ base: initial, state }), [initial]);
  const [queue, setQueue] = useState<VisitEvent[]>([]);
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
  const [status, setStatus] = useState<SyncStatus>("idle");
  const [rejected, setRejected] = useState<{ event: VisitEvent; error: string }[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const syncing = useRef(false);
  const supported = typeof window === "undefined" || isQueueSupported();

  const { state } = useMemo(() => projectVisit(server, queue), [server, queue]);
  const localBefore = queue.find((e) => e.type === "measurement" && e.role === "before");
  const localAfter = queue.find((e) => e.type === "measurement" && e.role === "after");

  const flush = useCallback(async () => {
    if (syncing.current) return;
    if (!navigator.onLine) {
      setStatus("offline");
      return;
    }
    syncing.current = true;
    try {
      const all = await getQueuedVisitEvents(visitId);
      // Superseded checklist/notes edits are dropped before sending
      const compacted = compactQueue(all);
      const dropped = all.filter((e) => !compacted.includes(e)).map((e) => e.id);
      await removeVisitEvents(dropped);
      if (compacted.length === 0) {
        setQueue([]);
        setStatus("idle");
        return;
      }
      setStatus("syncing");
      let res: Response;
      try {
        res = await fetch(`/api/v1/service-visits/${visitId}/sync`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({ events: compacted.slice(0, 50) }),
        });
      } catch {
        setStatus("offline");
        setQueue(compacted);
        return;
      }
      // Middleware redirects an expired session to /login (HTML)
      if (res.status === 401 || res.redirected || !res.headers.get("content-type")?.includes("application/json")) {
        setStatus("auth");
        setQueue(compacted);
        return;
      }
      if (!res.ok) {
        setStatus("error");
        setQueue(compacted);
        return;
      }
      const body = (await res.json()) as { results: SyncResult[]; visit: VisitState | null };
      const { queue: rest, rejected: rej } = applySyncResults(compacted, body.results);
      await removeVisitEvents(compacted.filter((e) => !rest.includes(e)).map((e) => e.id));
      if (body.visit) setServer(body.visit);
      setQueue(rest);
      if (rej.length) {
        setRejected((prev) => [...prev, ...rej]);
        toast(rej[0].error, "error");
      }
      setStatus(rest.length ? "error" : "idle");
      if (body.results.some((r) => r.ok)) router.refresh();
    } finally {
      syncing.current = false;
    }
  }, [visitId, router, toast, setServer]);

  // Load the local queue, keep this page available offline, watch connectivity
  useEffect(() => {
    if (supported) getQueuedVisitEvents(visitId).then(setQueue).then(flush);
    if (navigator.onLine) cachePages([window.location.pathname]);
    const goOnline = () => flush();
    const goOffline = () => setStatus("offline");
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, [visitId, flush, supported]);

  useEffect(() => {
    if (queue.length === 0) return;
    const t = setInterval(flush, RETRY_MS);
    return () => clearInterval(t);
  }, [queue.length, flush]);

  async function record(partial: Omit<VisitEvent, "id" | "visitId" | "at">): Promise<boolean> {
    setFormError(null);
    const event = { ...partial, id: crypto.randomUUID(), visitId, at: new Date().toISOString() } as VisitEvent;
    const checked = visitEventSchema.safeParse(event);
    if (!checked.success) {
      setFormError(checked.error.issues[0]?.message ?? "Dados inválidos");
      return false;
    }
    const t = applyVisitEvent(state, event);
    if (!t.ok) {
      setFormError(t.error);
      return false;
    }
    if (!supported) {
      setFormError("Este navegador não permite salvar o atendimento no aparelho.");
      return false;
    }
    await enqueueVisitEvent(event);
    setQueue((q) => [...q, event]);
    flush();
    return true;
  }

  function measurementFromForm(form: HTMLFormElement) {
    const fd = new FormData(form);
    const num = (k: string) => {
      const v = String(fd.get(k) ?? "").trim().replace(",", ".");
      return v === "" ? null : Number(v);
    };
    return {
      ph: num("ph"),
      chlorine: num("chlorine"),
      alkalinity: num("alkalinity") === null ? null : Math.round(num("alkalinity")!),
      hardness: num("hardness") === null ? null : Math.round(num("hardness")!),
      total_chlorine: num("total_chlorine"),
      cya: num("cya") === null ? null : Math.round(num("cya")!),
      temperature: num("temperature"),
    };
  }

  async function submitMeasurement(e: React.FormEvent<HTMLFormElement>, role: "before" | "after") {
    e.preventDefault();
    const form = e.currentTarget;
    const values = measurementFromForm(form);
    const ok = await record({ type: "measurement", role, values } as Omit<VisitEvent, "id" | "visitId" | "at">);
    if (ok) {
      form.reset();
      toast(role === "before" ? "Medição de chegada registrada" : "Medição de saída registrada");
    }
  }

  async function openPlan() {
    const result = await setActivePool(poolId);
    if (result?.error) return toast(result.error, "error");
    router.push("/plano");
  }

  const closed = state.status === "done" || state.status === "cancelled";
  const editable = canExecute && state.status === "in_progress";
  const pendingBefore = !!localBefore;

  return (
    <div className="flex flex-col gap-4">
      <SyncBanner online={online} status={status} pending={queue.length} onRetry={flush} />

      {rejected.length > 0 && (
        <div role="alert" className="glass p-3 border border-status-danger/40 flex flex-col gap-1">
          <p className="text-xs font-semibold text-status-danger"><span aria-hidden>✖ </span>Não foi possível salvar:</p>
          <ul className="text-xs text-ocean-200 list-disc pl-4">
            {rejected.map((r) => (
              <li key={r.event.id}>{r.error}</li>
            ))}
          </ul>
          <button type="button" onClick={() => setRejected([])} className="text-[11px] text-ocean-400 underline self-start">Ok</button>
        </div>
      )}

      {isStaff && !canExecute && !closed && (
        <p role="status" className="glass p-3 text-xs text-ocean-300">
          Este atendimento está atribuído a outra pessoa. Você pode acompanhar, mas não executar.
        </p>
      )}

      <ol className="flex flex-col gap-3">
        {/* 1. Check-in */}
        <Step n={1} title="Check-in" done={!!state.check_in_at} detail={state.check_in_at ? `às ${formatTimeBR(state.check_in_at)}` : null}>
          {!state.check_in_at && canExecute && state.status === "scheduled" && (
            <button type="button" className={primaryButton} onClick={() => record({ type: "check_in" })}>
              Cheguei — fazer check-in
            </button>
          )}
        </Step>

        {/* 2. Arrival reading */}
        <Step
          n={2}
          title="Medição de chegada"
          done={!!state.before_measurement_id}
          detail={readingText(readings.before, localBefore)}
        >
          {editable && !state.before_measurement_id && (
            <MeasurementForm id="before" onSubmit={(e) => submitMeasurement(e, "before")} submitLabel="Salvar medição de chegada" />
          )}
        </Step>

        {/* 3. Products (online only) */}
        <Step n={3} title="Correção química" done={applications.length > 0} detail={applications.length ? `${applications.length} aplicação(ões)` : null}>
          {applications.length > 0 && (
            <ul className="text-xs text-ocean-200 flex flex-col gap-0.5">
              {applications.map((a, i) => (
                <li key={i}>
                  {formatTimeBR(a.applied_at)} · {a.product_name} — {String(a.quantity_used).replace(".", ",")} {a.unit}
                </li>
              ))}
            </ul>
          )}
          {editable && (
            <>
              <button
                type="button"
                className={secondaryButton}
                disabled={!online || pendingBefore || !state.before_measurement_id}
                onClick={openPlan}
              >
                Abrir plano de tratamento
              </button>
              <p className="text-[11px] text-ocean-400">
                {!online
                  ? "Precisa de internet: a dose usa seu estoque e respeita os intervalos de segurança entre produtos."
                  : pendingBefore
                    ? "Aguarde a medição de chegada sincronizar."
                    : "O plano usa a medição de chegada. Volte aqui depois de aplicar."}
              </p>
            </>
          )}
        </Step>

        {/* 4. Services and notes */}
        <Step n={4} title="Serviços e observações" done={state.checklist.length > 0 || !!state.notes} detail={state.checklist.length ? `${state.checklist.length} serviço(s)` : null}>
          {editable ? (
            <ChecklistForm
              key={`${state.checklist.join(",")}|${state.notes ?? ""}`}
              checklist={state.checklist}
              notes={state.notes}
              onSave={async (items, notes) => {
                const changedItems = items.join(",") !== state.checklist.join(",");
                const changedNotes = (notes.trim() || null) !== state.notes;
                let ok = true;
                if (changedItems) ok = await record({ type: "checklist", items } as Omit<VisitEvent, "id" | "visitId" | "at">);
                if (ok && changedNotes) ok = await record({ type: "notes", text: notes } as Omit<VisitEvent, "id" | "visitId" | "at">);
                if (ok && (changedItems || changedNotes)) toast("Serviços salvos");
              }}
            />
          ) : (
            (state.checklist.length > 0 || state.notes) && (
              <div className="text-xs text-ocean-200">
                {CHECKLIST_ITEMS.filter((i) => state.checklist.includes(i.key)).map((i) => (
                  <p key={i.key}><span aria-hidden>✓ </span>{i.label}</p>
                ))}
                {state.notes && <p className="mt-1 whitespace-pre-line">{state.notes}</p>}
              </div>
            )
          )}
        </Step>

        {/* 5. Departure reading */}
        <Step n={5} title="Medição de saída (opcional)" done={!!state.after_measurement_id} detail={readingText(readings.after, localAfter)}>
          {editable && state.before_measurement_id && !state.after_measurement_id && (
            <MeasurementForm id="after" onSubmit={(e) => submitMeasurement(e, "after")} submitLabel="Salvar medição de saída" />
          )}
        </Step>

        {/* 6. Check-out */}
        <Step n={6} title="Check-out" done={state.status === "done"} detail={state.check_out_at ? `às ${formatTimeBR(state.check_out_at)}` : null}>
          {editable && (
            <button
              type="button"
              className={primaryButton}
              disabled={!state.before_measurement_id}
              onClick={async () => {
                if (await record({ type: "check_out" })) toast("Atendimento concluído");
              }}
            >
              Finalizar atendimento
            </button>
          )}
        </Step>
      </ol>

      {formError && <p role="alert" className="text-xs text-status-danger">{formError}</p>}
    </div>
  );
}

function readingText(server: ReadingSummary | null, local: VisitEvent | undefined): string | null {
  const v = server ?? (local && local.type === "measurement" ? local.values : null);
  if (!v) return null;
  const f = (n: number) => String(n).replace(".", ",");
  return `pH ${f(v.ph)} · cloro ${f(v.chlorine)} · alc. ${f(v.alkalinity)}${!server ? " (no aparelho)" : ""}`;
}

function Step({ n, title, done, detail, children }: { n: number; title: string; done: boolean; detail: string | null; children?: React.ReactNode }) {
  return (
    <li className="glass p-4 flex flex-col gap-3" aria-label={`Etapa ${n}: ${title}${done ? " (feito)" : ""}`}>
      <div className="flex items-center gap-3">
        <span
          className={`w-7 h-7 shrink-0 rounded-full grid place-items-center text-xs font-bold ${
            done ? "bg-status-ok/20 text-status-ok" : "bg-white/10 text-ocean-300"
          }`}
          aria-hidden
        >
          {done ? "✓" : n}
        </span>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-white">{title}</p>
          {detail && <p className="text-[11px] text-ocean-400">{detail}</p>}
        </div>
      </div>
      {children}
    </li>
  );
}

const FIELDS: { name: string; label: string; required?: boolean; hint: string }[] = [
  { name: "ph", label: "pH", required: true, hint: "0–14" },
  { name: "chlorine", label: "Cloro livre (mg/L)", required: true, hint: "0–20" },
  { name: "alkalinity", label: "Alcalinidade (ppm)", required: true, hint: "0–1000" },
  { name: "total_chlorine", label: "Cloro total (mg/L)", hint: "opcional" },
  { name: "hardness", label: "Dureza cálcica (mg/L)", hint: "opcional" },
  { name: "cya", label: "CYA (ppm)", hint: "opcional" },
  { name: "temperature", label: "Temperatura da água (°C)", hint: "opcional" },
];

function MeasurementForm({ id, onSubmit, submitLabel }: { id: string; onSubmit: (e: React.FormEvent<HTMLFormElement>) => void; submitLabel: string }) {
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3" aria-label={submitLabel}>
      <div className="grid grid-cols-2 gap-3">
        {FIELDS.map((f) => (
          <div key={f.name} className="flex flex-col gap-1">
            <label htmlFor={`${id}-${f.name}`} className={labelClass}>
              {f.label} {f.required && <span aria-hidden>*</span>}
            </label>
            <input
              id={`${id}-${f.name}`}
              name={f.name}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              enterKeyHint="next"
              required={f.required}
              pattern="[0-9]+([.,][0-9]+)?"
              aria-describedby={`${id}-${f.name}-hint`}
              className={`${inputClass} user-invalid:ring-2 user-invalid:ring-status-danger`}
            />
            <span id={`${id}-${f.name}-hint`} className="text-[10px] text-ocean-400/70">{f.hint}</span>
          </div>
        ))}
      </div>
      <button type="submit" className={primaryButton}>{submitLabel}</button>
    </form>
  );
}

function ChecklistForm({
  checklist,
  notes,
  onSave,
}: {
  checklist: string[];
  notes: string | null;
  onSave: (items: ChecklistKey[], notes: string) => void;
}) {
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        onSave(fd.getAll("items").map(String) as ChecklistKey[], String(fd.get("notes") ?? ""));
      }}
    >
      <fieldset className="flex flex-col gap-1">
        <legend className={`${labelClass} mb-1`}>Serviços feitos</legend>
        {CHECKLIST_ITEMS.map((i) => (
          <div key={i.key} className="flex items-center gap-2 py-1">
            <input
              type="checkbox"
              id={`chk-${i.key}`}
              name="items"
              value={i.key}
              defaultChecked={checklist.includes(i.key)}
              className="w-5 h-5 accent-ocean-500"
            />
            <label htmlFor={`chk-${i.key}`} className="text-sm text-ocean-100">{i.label}</label>
          </div>
        ))}
      </fieldset>
      <div className="flex flex-col gap-1">
        <label htmlFor="visit-notes-field" className={labelClass}>Observações para o cliente</label>
        <textarea id="visit-notes-field" name="notes" rows={3} maxLength={4000} defaultValue={notes ?? ""} className={inputClass} />
      </div>
      <button type="submit" className={secondaryButton}>Salvar serviços</button>
    </form>
  );
}

function SyncBanner({ online, status, pending, onRetry }: { online: boolean; status: SyncStatus; pending: number; onRetry: () => void }) {
  if (online && pending === 0 && status === "idle") {
    return (
      <p role="status" className="text-[11px] text-status-ok">
        <span aria-hidden>✓ </span>Tudo sincronizado
      </p>
    );
  }
  const text = !online
    ? `Sem internet — ${pending} registro(s) salvos no aparelho. Sincroniza sozinho quando a conexão voltar.`
    : status === "auth"
      ? "Sessão expirada: entre de novo para sincronizar. Os registros continuam salvos no aparelho."
      : status === "syncing"
        ? "Sincronizando…"
        : `${pending} registro(s) aguardando sincronização.`;
  return (
    <div role="status" className="glass p-3 flex items-center justify-between gap-3 border border-status-warning/40">
      <p className="text-xs text-status-warning">
        <span aria-hidden>{online ? "⏳ " : "📴 "}</span>
        {text}
      </p>
      {online && status !== "syncing" && pending > 0 && (
        <button type="button" onClick={onRetry} className="text-xs text-ocean-200 underline shrink-0">
          Tentar agora
        </button>
      )}
    </div>
  );
}
