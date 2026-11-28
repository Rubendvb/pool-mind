"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { createCompany } from "@/app/(app)/pro/actions";
import { useToast } from "@/components/ui/Toast";
import { inputClass, labelClass, primaryButton } from "./styles";

/** Onboarding of the B2B area: creates a company where the user is the owner */
export function CreateCompanyForm() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  const { toast } = useToast();

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPending(true);
    setError(null);
    const result = await createCompany(new FormData(e.currentTarget));
    setPending(false);
    if ("error" in result && result.error) {
      setError(result.error);
      return;
    }
    toast("Empresa criada!");
    router.refresh();
  }

  return (
    <form onSubmit={handleSubmit} className="glass-strong p-5 flex flex-col gap-4" aria-labelledby="company-title">
      <div>
        <h2 id="company-title" className="text-base font-semibold text-white">Criar minha empresa</h2>
        <p className="text-xs text-ocean-400 mt-1">
          Para quem cuida de piscinas de clientes: cadastro de clientes e imóveis, agenda da equipe, atendimento em
          campo (funciona sem internet) e relatório em PDF para enviar pelo WhatsApp.
        </p>
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="company-name" className={labelClass}>
          Nome da empresa <span aria-hidden>*</span>
        </label>
        <input
          id="company-name"
          name="name"
          required
          maxLength={120}
          autoComplete="organization"
          enterKeyHint="done"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "company-error" : undefined}
          className={inputClass}
        />
      </div>
      {error && <p id="company-error" role="alert" className="text-xs text-status-danger">{error}</p>}
      <button type="submit" disabled={pending} aria-busy={pending} className={primaryButton}>
        {pending ? "Criando…" : "Criar empresa"}
      </button>
      <p className="text-[11px] text-ocean-400/80">
        Suas piscinas pessoais continuam como estão. As piscinas dos clientes ficam na empresa.
      </p>
    </form>
  );
}
