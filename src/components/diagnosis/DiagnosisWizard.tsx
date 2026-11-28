"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import type { Measurement, PoolType } from "@/types";
import {
  SYMPTOMS,
  TREES,
  buildContext,
  runDiagnosis,
  type Confidence,
  type DiagnosisResult,
  type Symptom,
} from "@/lib/diagnosis";
import { formatDateTimeBR } from "@/lib/utils/date";
import { CreatePlanButton } from "@/components/treatment/PlanButtons";

interface Props {
  measurement: Measurement | null;
  poolType: PoolType;
  poolId: string;
  hasActivePlan: boolean;
  hasPendingChlorineStep: boolean;
  serverNow: string;
}

const SYMPTOM_ICON: Record<Symptom, string> = {
  green: "🟢",
  cloudy: "🌫️",
  chlorine_smell: "👃",
  oily: "💧",
};

const CONFIDENCE: Record<Confidence, { label: string; cls: string }> = {
  confirmado: { label: "✓ Confirmado pelos dados", cls: "border-status-ok/30 bg-status-ok/10 text-status-ok" },
  provavel: { label: "? Provável", cls: "border-status-warning/30 bg-status-warning/10 text-status-warning" },
};

export function DiagnosisWizard({
  measurement,
  poolType,
  poolId,
  hasActivePlan,
  hasPendingChlorineStep,
  serverNow,
}: Props) {
  const [symptom, setSymptom] = useState<Symptom | null>(null);
  const [answers, setAnswers] = useState<Record<string, boolean>>({});
  const [history, setHistory] = useState<string[]>([]);

  // Freshness uses the server clock of this render: stable between server and client
  const ctx = useMemo(() => buildContext(measurement, new Date(serverNow), poolType), [measurement, serverNow, poolType]);
  const outcome = symptom ? runDiagnosis(TREES[symptom], ctx, answers) : null;

  function restart() {
    setSymptom(null);
    setAnswers({});
    setHistory([]);
  }

  function answer(id: string, value: boolean) {
    setAnswers((a) => ({ ...a, [id]: value }));
    setHistory((h) => [...h, id]);
  }

  function back() {
    const last = history[history.length - 1];
    if (!last) return restart();
    setHistory((h) => h.slice(0, -1));
    setAnswers((a) => {
      const next = { ...a };
      delete next[last];
      return next;
    });
  }

  const measurementInfo = measurement ? (
    <p className="text-xs text-ocean-400">
      Última medição: {formatDateTimeBR(measurement.measured_at)}
      {ctx.fresh ? " (recente)" : " — mais de 24 h: as conclusões ficam como prováveis"}
    </p>
  ) : (
    <p className="text-xs text-status-warning">Nenhuma medição registrada: as conclusões ficam como prováveis.</p>
  );

  if (!symptom || !outcome) {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-sm text-ocean-300">O que você está vendo na piscina?</p>
        {measurementInfo}
        <div className="grid grid-cols-1 gap-2">
          {SYMPTOMS.map((s) => (
            <button
              key={s}
              onClick={() => setSymptom(s)}
              className="glass p-4 text-left flex items-start gap-3 hover:ring-1 hover:ring-ocean-500 rounded-xl transition"
            >
              <span className="text-2xl" aria-hidden>
                {SYMPTOM_ICON[s]}
              </span>
              <span>
                <span className="block text-sm font-semibold text-white">{TREES[s].title}</span>
                <span className="block text-xs text-ocean-400">{TREES[s].description}</span>
              </span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  const tree = TREES[symptom];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold text-white">
          {SYMPTOM_ICON[symptom]} {tree.title}
        </p>
        <button onClick={restart} className="text-xs text-ocean-400 underline">
          Recomeçar
        </button>
      </div>
      {measurementInfo}

      {outcome.status === "question" ? (
        <div className="glass p-4 flex flex-col gap-3" aria-live="polite">
          <p className="text-[10px] font-semibold text-ocean-400 uppercase tracking-wider">
            Pergunta {outcome.answered + 1}
          </p>
          <p className="text-sm text-white">{outcome.question.text}</p>
          {outcome.question.help && <p className="text-xs text-ocean-400">{outcome.question.help}</p>}
          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={() => answer(outcome.question.id, true)}
              className="bg-ocean-700 hover:bg-ocean-600 text-white font-semibold text-sm py-2.5 rounded-xl"
            >
              Sim
            </button>
            <button
              onClick={() => answer(outcome.question.id, false)}
              className="glass text-ocean-200 font-semibold text-sm py-2.5 rounded-xl"
            >
              Não
            </button>
          </div>
          {history.length > 0 && (
            <button onClick={back} className="text-xs text-ocean-400 underline self-start">
              ← Voltar
            </button>
          )}
        </div>
      ) : (
        <ResultView
          result={outcome.result}
          poolId={poolId}
          hasActivePlan={hasActivePlan}
          hasPendingChlorineStep={hasPendingChlorineStep}
          freshMeasurement={ctx.fresh}
          onBack={history.length > 0 ? back : undefined}
        />
      )}
    </div>
  );
}

function ResultView({
  result,
  poolId,
  hasActivePlan,
  hasPendingChlorineStep,
  freshMeasurement,
  onBack,
}: {
  result: DiagnosisResult;
  poolId: string;
  hasActivePlan: boolean;
  hasPendingChlorineStep: boolean;
  freshMeasurement: boolean;
  onBack?: () => void;
}) {
  return (
    <div className="flex flex-col gap-3" aria-live="polite">
      {result.noShock && hasPendingChlorineStep && (
        <div className="glass border border-status-danger/40 p-3">
          <p className="text-xs font-semibold text-status-danger">
            ⛔ O plano ativo tem uma etapa de cloro. Não a aplique antes de tratar os metais.
          </p>
        </div>
      )}

      {result.alerts.length > 0 && (
        <ul className="glass border border-status-warning/30 p-3 flex flex-col gap-1">
          {result.alerts.map((a) => (
            <li key={a} className="text-xs text-status-warning leading-snug">
              ⚠️ {a}
            </li>
          ))}
        </ul>
      )}

      <section className="glass p-4 flex flex-col gap-2">
        <h2 className="text-xs font-semibold text-ocean-400 uppercase tracking-wider">Causas</h2>
        {result.causes.length === 0 && <p className="text-xs text-ocean-300">Nenhuma causa identificada.</p>}
        {result.causes.map((c) => (
          <div key={c.text} className="flex flex-col gap-1">
            <p className="text-sm text-white">{c.text}</p>
            <span
              className={`self-start text-[10px] font-semibold px-2 py-0.5 rounded-full border ${CONFIDENCE[c.confidence].cls}`}
            >
              {CONFIDENCE[c.confidence].label}
            </span>
          </div>
        ))}
      </section>

      {(result.missing.length > 0 || result.measure.length > 0) && (
        <section className="glass p-4 flex flex-col gap-2">
          <h2 className="text-xs font-semibold text-ocean-400 uppercase tracking-wider">Para confirmar</h2>
          {result.missing.length > 0 && (
            <ul className="list-disc pl-4 text-xs text-ocean-300">
              {result.missing.map((m) => (
                <li key={m}>Falta: {m}</li>
              ))}
            </ul>
          )}
          {result.measure.length > 0 && (
            <p className="text-xs text-ocean-300">
              <span className="text-ocean-400">Meça:</span> {result.measure.join(", ")}
            </p>
          )}
          <Link href="/medicoes" className="text-xs text-ocean-300 underline">
            Registrar medição
          </Link>
        </section>
      )}

      {result.actions.length > 0 && (
        <section className="glass p-4 flex flex-col gap-2">
          <h2 className="text-xs font-semibold text-ocean-400 uppercase tracking-wider">O que fazer</h2>
          <ol className="list-decimal pl-4 flex flex-col gap-1 text-sm text-ocean-200">
            {result.actions.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ol>
        </section>
      )}

      {result.usePlan && !result.noShock && (
        <section className="glass p-4 flex flex-col gap-2">
          <p className="text-xs text-ocean-300">As doses dos produtos são calculadas no plano de tratamento.</p>
          {hasActivePlan ? (
            <Link
              href="/plano"
              className="bg-ocean-700 hover:bg-ocean-600 text-white font-semibold text-sm py-2.5 px-4 rounded-xl text-center"
            >
              📋 Abrir plano de tratamento
            </Link>
          ) : freshMeasurement ? (
            <CreatePlanButton poolId={poolId} />
          ) : (
            // A plan built from a stale reading would dose for water that no longer exists
            <>
              <Link
                href="/medicoes"
                className="bg-ocean-700 hover:bg-ocean-600 text-white font-semibold text-sm py-2.5 px-4 rounded-xl text-center"
              >
                🧪 Registrar medição primeiro
              </Link>
              <p className="text-[11px] text-ocean-400">
                Sem medição das últimas 24 h. Meça a água e depois gere o plano.
              </p>
            </>
          )}
        </section>
      )}

      <p className="text-xs text-ocean-400">
        <span className="font-semibold">Resolvido quando:</span> {result.resolution}
      </p>

      {onBack && (
        <button onClick={onBack} className="text-xs text-ocean-400 underline self-start">
          ← Voltar
        </button>
      )}
    </div>
  );
}
