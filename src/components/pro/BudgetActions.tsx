"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { deleteBudget, setBudgetStatus } from "@/app/(app)/pro/orcamentos/actions";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { BUDGET_STATUS_META, BUDGET_TRANSITIONS, transitionLabel, type BudgetStatus } from "@/lib/erp";
import { FormFooter } from "./FormParts";
import { primaryButton, secondaryButton } from "./styles";
import { useModalForm } from "./useModalForm";

export function BudgetStatusButtons({ budgetId, status }: { budgetId: string; status: BudgetStatus }) {
  const [pending, startTransition] = useTransition();
  const { toast } = useToast();

  function move(to: BudgetStatus) {
    startTransition(async () => {
      try {
        const result = await setBudgetStatus(budgetId, to);
        toast(result?.error ?? `Orçamento: ${BUDGET_STATUS_META[to].label.toLowerCase()}`, result?.error ? "error" : "success");
      } catch {
        toast("Sem conexão com o servidor. Tente de novo.", "error");
      }
    });
  }

  return (
    <div className="flex flex-col gap-2">
      {BUDGET_TRANSITIONS[status].map((to, i) => (
        <button
          key={to}
          type="button"
          disabled={pending}
          aria-busy={pending}
          onClick={() => move(to)}
          className={i === 0 && status !== "done" && status !== "rejected" ? primaryButton : secondaryButton}
        >
          {transitionLabel(status, to)}
        </button>
      ))}
    </div>
  );
}

export function DeleteBudgetButton({ budgetId }: { budgetId: string }) {
  const router = useRouter();
  const f = useModalForm(() => deleteBudget(budgetId), "Rascunho excluído", () => router.replace("/pro/orcamentos"));
  return (
    <>
      <button type="button" onClick={f.show} className="py-2 text-xs text-status-danger underline self-center">
        Excluir rascunho
      </button>
      <Modal open={f.open} onClose={f.close} title="Excluir rascunho?">
        <form onSubmit={f.handleSubmit} className="flex flex-col gap-4">
          <p className="text-sm text-ocean-300">O orçamento e os itens dele serão apagados.</p>
          <FormFooter error={f.error} pending={f.pending} label="Excluir rascunho" />
          <button type="button" onClick={f.close} disabled={f.pending} className={secondaryButton}>Cancelar</button>
        </form>
      </Modal>
    </>
  );
}

/** Generates the PDF (route handler) and offers the link + WhatsApp message */
export function BudgetPdfPanel({ budgetId }: { budgetId: string }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ url: string; whatsapp: string; hasClientPhone: boolean } | null>(null);

  async function generate() {
    setPending(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/budgets/${budgetId}/pdf`, { method: "POST", credentials: "same-origin" });
      const body = res.headers.get("content-type")?.includes("application/json") ? await res.json() : null;
      if (!res.ok || !body?.url) {
        setError(body?.error?.message ?? "Não foi possível gerar o PDF. Verifique a conexão.");
        return;
      }
      setResult(body);
    } catch {
      setError("Sem conexão: o PDF é gerado no servidor. Tente quando a internet voltar.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="glass p-4 flex flex-col gap-3" aria-labelledby="budget-pdf-title">
      <h2 id="budget-pdf-title" className="text-sm font-semibold text-white">PDF para o cliente</h2>
      {error && <p role="alert" className="text-sm text-status-danger"><span aria-hidden>⚠ </span>{error}</p>}
      {result ? (
        <div className="flex flex-col gap-2" role="status">
          <p className="text-[11px] text-ocean-400">Link do PDF válido por 7 dias.</p>
          <div className="grid grid-cols-2 gap-2">
            <a href={result.url} target="_blank" rel="noopener noreferrer" className={`${primaryButton} text-center`}>Abrir PDF</a>
            <a
              href={result.whatsapp}
              target="_blank"
              rel="noopener noreferrer"
              className="py-3 px-4 rounded-xl text-sm font-semibold text-center border border-status-ok/40 text-status-ok hover:bg-status-ok/10"
            >
              Enviar no WhatsApp
            </a>
          </div>
          {!result.hasClientPhone && (
            <p className="text-[11px] text-ocean-400">Cliente sem telefone válido com DDD: o WhatsApp vai pedir o contato.</p>
          )}
        </div>
      ) : (
        <button type="button" onClick={generate} disabled={pending} aria-busy={pending} className={secondaryButton}>
          {pending ? "Gerando PDF…" : "Gerar PDF e compartilhar"}
        </button>
      )}
    </section>
  );
}
