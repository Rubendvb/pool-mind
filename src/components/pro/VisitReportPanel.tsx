"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@/components/ui/Toast";
import { formatDateTimeBR } from "@/lib/utils/date";
import { primaryButton } from "./styles";

/** Generates the visit PDF (route handler) and offers the link + WhatsApp message */
export function VisitReportPanel({ visitId, generatedAt }: { visitId: string; generatedAt: string | null }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ url: string; whatsapp: string; hasClientPhone: boolean } | null>(null);
  const { toast } = useToast();
  const router = useRouter();

  async function generate() {
    setPending(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/service-visits/${visitId}/report`, { method: "POST", credentials: "same-origin" });
      const body = res.headers.get("content-type")?.includes("application/json") ? await res.json() : null;
      if (!res.ok || !body?.url) {
        setError(body?.error?.message ?? "Não foi possível gerar o relatório. Verifique a conexão.");
        return;
      }
      setResult(body);
      toast("Relatório gerado");
      // The route handler saved the report date: drop the pages kept by the router
      router.refresh();
    } catch {
      setError("Sem conexão: o relatório é gerado no servidor. Tente quando a internet voltar.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="glass p-4 flex flex-col gap-3" aria-labelledby="report-title">
      <h2 id="report-title" className="text-sm font-semibold text-white">Relatório para o cliente</h2>
      {generatedAt && !result && (
        <p className="text-[11px] text-ocean-400">Último PDF gerado em {formatDateTimeBR(generatedAt)}.</p>
      )}
      {error && <p role="alert" className="text-xs text-status-danger">{error}</p>}
      {result ? (
        <div className="flex flex-col gap-2" role="status">
          <p className="text-[11px] text-ocean-400">Link do PDF válido por 7 dias.</p>
          <div className="grid grid-cols-2 gap-2">
            <a
              href={result.url}
              target="_blank"
              rel="noopener noreferrer"
              className="py-2.5 rounded-xl text-sm font-semibold text-center bg-ocean-700 hover:bg-ocean-600 text-white"
            >
              Abrir PDF
            </a>
            <a
              href={result.whatsapp}
              target="_blank"
              rel="noopener noreferrer"
              className="py-2.5 rounded-xl text-sm font-semibold text-center border border-status-ok/40 text-status-ok hover:bg-status-ok/10"
            >
              Enviar no WhatsApp
            </a>
          </div>
          {!result.hasClientPhone && (
            <p className="text-[11px] text-ocean-400">Cliente sem telefone cadastrado: o WhatsApp vai pedir o contato.</p>
          )}
        </div>
      ) : (
        <button type="button" onClick={generate} disabled={pending} aria-busy={pending} className={primaryButton}>
          {pending ? "Gerando PDF…" : generatedAt ? "Gerar de novo e compartilhar" : "Gerar PDF e compartilhar"}
        </button>
      )}
    </section>
  );
}
