"use client";
import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { Product, TreatmentStep } from "@/types";
import { canApply, stepStates, type CarryOverStep, type StepState } from "@/lib/treatment/plan";
import { RegeneratePlanButton } from "./PlanButtons";
import { completePlanStep } from "@/app/(app)/plano/actions";
import { calcApplicationCost, formatCurrency } from "@/lib/finance";
import { formatDateTimeBR, formatRemaining } from "@/lib/utils/date";
import { DosageDetailsView, DosageWarnings } from "@/components/dashboard/DosageDetailsView";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";

interface Props {
  planId: string;
  steps: TreatmentStep[];
  /** Steps done in earlier plans of the pool (acid ↔ chlorine safety floor) */
  carryOver: CarryOverStep[];
  products: Product[];
  lastMeasurementAt: string | null;
  /** Server clock at render time: first paint matches the server HTML (no hydration mismatch) */
  serverNow: string;
  /** Read-only member of a shared pool: no actions */
  readOnly?: boolean;
}

const TICK_MS = 15_000;
/** Shared pools: another member may finish a step — re-read the plan from the server */
const REFRESH_MS = 60_000;

/** Status shown with icon + text (never colour alone) */
const STATE_BADGE: Record<StepState["kind"], { icon: string; label: string; cls: string }> = {
  done: { icon: "✓", label: "Concluída", cls: "border-status-ok/30 bg-status-ok/10 text-status-ok" },
  skipped: { icon: "↷", label: "Pulada", cls: "border-white/10 bg-white/5 text-ocean-400" },
  locked: { icon: "🔒", label: "Aguardando", cls: "border-white/10 bg-white/5 text-ocean-400" },
  waiting: { icon: "⏳", label: "Em intervalo", cls: "border-status-warning/30 bg-status-warning/10 text-status-warning" },
  needs_retest: { icon: "🧪", label: "Medir de novo", cls: "border-status-warning/30 bg-status-warning/10 text-status-warning" },
  needs_update: { icon: "↻", label: "Atualizar plano", cls: "border-status-warning/30 bg-status-warning/10 text-status-warning" },
  ready: { icon: "▶", label: "Liberada", cls: "border-ocean-500/40 bg-ocean-700/30 text-ocean-200" },
};

export function PlanStepper({ planId, steps, carryOver, products, lastMeasurementAt, serverNow, readOnly = false }: Props) {
  // Ticking clock for the countdown; the server re-checks the release rule
  const [now, setNow] = useState(() => new Date(serverNow));
  useEffect(() => {
    const tick = () => setNow(new Date());
    const first = setTimeout(tick, 0);
    const id = setInterval(tick, TICK_MS);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, []);

  // Re-fetch server data on focus and every minute, so a step finished by another
  // member of a shared pool doesn't keep showing as "ready" here
  const router = useRouter();
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    const id = setInterval(refresh, REFRESH_MS);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [router]);

  const states = stepStates(steps, now, lastMeasurementAt, carryOver);
  const doneCount = steps.filter((s) => s.status !== "pending").length;

  return (
    <div className="flex flex-col gap-3">
      <div>
        <div className="flex justify-between text-xs text-ocean-400 mb-1">
          <span>Progresso</span>
          <span>
            {doneCount} de {steps.length} etapas
          </span>
        </div>
        <div
          className="h-2 rounded-full bg-white/5 overflow-hidden"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={steps.length}
          aria-valuenow={doneCount}
        >
          <div
            className="h-full bg-ocean-500 transition-all"
            style={{ width: `${steps.length ? (doneCount / steps.length) * 100 : 0}%` }}
          />
        </div>
      </div>

      <ol className="flex flex-col gap-3">
        {steps.map((step) => (
          <StepCard
            key={step.id}
            planId={planId}
            step={step}
            state={states.get(step.id) ?? { kind: "locked" }}
            now={now}
            product={step.product_id ? products.find((p) => p.id === step.product_id) : undefined}
            readOnly={readOnly}
          />
        ))}
      </ol>
    </div>
  );
}

function StepCard({
  planId,
  step,
  state,
  now,
  product,
  readOnly,
}: {
  planId: string;
  readOnly: boolean;
  step: TreatmentStep;
  state: StepState;
  now: Date;
  product?: Product;
}) {
  const badge = STATE_BADGE[state.kind];
  const rec = step.recommendation;
  const current =
    state.kind === "ready" ||
    state.kind === "waiting" ||
    state.kind === "needs_retest" ||
    state.kind === "needs_update";
  const finished = state.kind === "done" || state.kind === "skipped";

  return (
    <li
      className={`glass p-4 flex flex-col gap-2 ${current ? "ring-1 ring-ocean-500/60" : ""} ${
        finished ? "opacity-70" : ""
      }`}
      aria-current={current ? "step" : undefined}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold text-ocean-400 uppercase tracking-wider">Etapa {step.position}</p>
          <p className="text-sm font-semibold text-white">{step.product_name}</p>
          {step.action === "add" && step.amount > 0 && !step.blocked_reason && (
            <p className="text-xs text-ocean-300">
              Dose calculada: <strong className="text-white">{Number(step.amount).toLocaleString("pt-BR")} {step.unit}</strong>
            </p>
          )}
          {step.blocked_reason && <p className="text-xs text-status-warning">⚠️ {step.blocked_reason}</p>}
          {step.note && <p className="text-xs text-ocean-300">{step.note}</p>}
        </div>
        <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border whitespace-nowrap ${badge.cls}`}>
          {badge.icon} {badge.label}
        </span>
      </div>

      {state.kind === "done" && step.finished_at && (
        <p className="text-xs text-ocean-400">
          Feita em {formatDateTimeBR(step.finished_at)}
          {step.applied_amount !== null && ` · ${Number(step.applied_amount).toLocaleString("pt-BR")} ${step.applied_unit ?? ""}`}
          {step.application_id && " · estoque debitado"}
        </p>
      )}

      {!finished && (
        <>
          {rec.details?.ppe && rec.details.ppe.length > 0 && (
            <p className="text-xs text-ocean-300">
              <span className="text-ocean-400">EPI:</span> {rec.details.ppe.join(", ")}
            </p>
          )}
          {rec.details?.instructions && <p className="text-xs text-ocean-300 leading-snug">{rec.details.instructions}</p>}
          <DosageWarnings details={rec.details} />
          <DosageDetailsView details={rec.details} />
        </>
      )}

      {state.kind === "waiting" && (
        <div className="bg-status-warning/10 border border-status-warning/20 rounded-lg px-3 py-2">
          <p className="text-xs text-status-warning font-semibold">
            ⏳ Liberada em {formatRemaining(new Date(state.releasesAt).getTime() - now.getTime())}
          </p>
          <p className="text-[11px] text-ocean-300">
            {state.reason} · às {formatDateTimeBR(state.releasesAt)}. Mantenha a bomba ligada.
          </p>
        </div>
      )}

      {state.kind === "needs_retest" && (
        <div className="bg-status-warning/10 border border-status-warning/20 rounded-lg px-3 py-2 flex flex-col gap-1">
          <p className="text-xs text-status-warning font-semibold">🧪 Meça a água de novo antes desta etapa</p>
          <p className="text-[11px] text-ocean-300">
            A dose foi estimada com o valor esperado depois da etapa anterior. Registre uma medição e atualize o plano.
          </p>
          <Link href="/medicoes" className="text-xs text-ocean-300 underline">
            Ir para Medições
          </Link>
        </div>
      )}

      {state.kind === "needs_update" && (
        <div className="bg-status-warning/10 border border-status-warning/20 rounded-lg px-3 py-2 flex flex-col gap-2">
          <p className="text-xs text-status-warning font-semibold">↻ Nova medição registrada</p>
          <p className="text-[11px] text-ocean-300">
            A dose desta etapa foi estimada antes da medição. Atualize o plano para recalcular com os valores atuais.
          </p>
          {!readOnly && <RegeneratePlanButton planId={planId} />}
        </div>
      )}

      {current && !readOnly && <StepActions step={step} state={state} product={product} />}
    </li>
  );
}

const inputClass =
  "glass px-3 py-2.5 text-white placeholder-ocean-400/50 outline-none focus:ring-1 focus:ring-ocean-500 rounded-xl text-sm";

function StepActions({ step, state, product }: { step: TreatmentStep; state: StepState; product?: Product }) {
  const [isPending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [qty, setQty] = useState(String(step.amount));
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const { toast } = useToast();

  const ready = state.kind === "ready";
  const withStock = ready && canApply(step) && !!product;
  const qtyNum = parseFloat(qty.replace(",", ".")) || 0;
  const cost = product ? calcApplicationCost(qtyNum, step.unit, product) : null;

  function run(mode: "apply" | "done" | "skip", quantity: number | null = null) {
    setError(null);
    startTransition(async () => {
      const result = await completePlanStep({ stepId: step.id, mode, quantity, notes: notes || null });
      if (result?.error) {
        setError(result.error);
        if (!open) toast(result.error, "error");
      } else {
        setOpen(false);
        toast(mode === "skip" ? "Etapa pulada" : "Etapa concluída");
      }
    });
  }

  return (
    <div className="flex flex-col gap-2 pt-1">
      <div className="flex flex-wrap gap-2">
        {withStock && (
          <button
            onClick={() => {
              setQty(String(step.amount));
              setError(null);
              setOpen(true);
            }}
            disabled={isPending}
            className="bg-ocean-700 hover:bg-ocean-600 disabled:opacity-50 text-white font-semibold text-xs py-2 px-3 rounded-xl transition-colors"
          >
            Registrar aplicação
          </button>
        )}
        {ready && (
          <button
            onClick={() => run("done")}
            disabled={isPending}
            className="glass px-3 py-2 text-xs font-semibold text-ocean-300 hover:text-white disabled:opacity-50 rounded-xl"
          >
            {step.action === "reduce" ? "Feito" : withStock ? "Feito sem debitar estoque" : "Marcar como feito"}
          </button>
        )}
        <button
          onClick={() => run("skip")}
          disabled={isPending}
          className="px-3 py-2 text-xs text-ocean-400 underline disabled:opacity-50"
        >
          Pular etapa
        </button>
      </div>
      {error && !open && (
        <p role="alert" className="text-xs text-status-danger">
          {error}
        </p>
      )}

      {product && (
        <Modal open={open} onClose={() => !isPending && setOpen(false)} title={`Etapa ${step.position}: aplicação`}>
          <div className="flex flex-col gap-4">
            <div>
              <p className="text-sm font-semibold text-white">{product.name}</p>
              <p className="text-xs text-ocean-400 mt-0.5">
                Dose calculada: {Number(step.amount).toLocaleString("pt-BR")} {step.unit}
                {product.quantity !== null && ` · estoque: ${product.quantity} ${product.unit}`}
              </p>
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor={`qty-${step.id}`} className="text-xs text-ocean-400 font-medium">
                Quantidade aplicada ({step.unit})
              </label>
              <input
                id={`qty-${step.id}`}
                type="number"
                inputMode="decimal"
                min="0"
                // Doses in kg/L carry 3 decimals (1 g / 1 ml)
                step="any"
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                className={inputClass}
              />
              {qtyNum > Number(step.amount) * 1.2 && (
                <p className="text-xs text-status-warning">⚠️ Mais de 20% acima da dose calculada.</p>
              )}
            </div>
            {cost !== null && (
              <p className="text-xs text-ocean-300 text-center">Custo estimado: {formatCurrency(cost)}</p>
            )}
            <div className="flex flex-col gap-1">
              <label htmlFor={`notes-${step.id}`} className="text-xs text-ocean-400 font-medium">
                Observações
              </label>
              <input
                id={`notes-${step.id}`}
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Opcional"
                className={inputClass}
              />
            </div>
            <p className="text-[11px] text-ocean-400/80">
              Aplique um produto por vez, sem misturar, com a bomba ligada.
            </p>
            {error && (
              <p role="alert" className="text-sm text-status-danger bg-status-danger/10 px-3 py-2 rounded-lg">
                {error}
              </p>
            )}
            <button
              onClick={() => {
                if (qtyNum <= 0) {
                  setError("Quantidade deve ser maior que zero");
                  return;
                }
                run("apply", qtyNum);
              }}
              disabled={isPending}
              aria-busy={isPending}
              className="bg-ocean-700 hover:bg-ocean-600 disabled:opacity-50 text-white font-semibold py-3 rounded-xl transition-colors"
            >
              {isPending ? "Registrando..." : "Confirmar aplicação"}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
