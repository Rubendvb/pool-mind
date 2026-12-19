import Link from "next/link";
import { Header } from "@/components/layout/Header";
import { LogoutButton } from "@/components/layout/LogoutButton";
import { getCurrentUser } from "@/lib/supabase/user";

export default async function ConfiguracoesPage() {
  const user = await getCurrentUser();

  return (
    <main className="pb-24 max-w-lg mx-auto w-full">
      <Header title="Configurações" subtitle="Conta e preferências" />

      <div className="px-4 flex flex-col gap-4">
        {/* Conta */}
        <section>
          <h2 className="text-xs font-semibold text-ocean-400 uppercase tracking-wider mb-2">
            Conta
          </h2>
          <div className="glass p-4 flex flex-col gap-3">
            <div>
              <p className="text-xs text-ocean-400 font-medium">E-mail</p>
              <p className="text-sm text-white mt-0.5">{user?.email ?? "—"}</p>
            </div>
            <div className="border-t border-white/10" />
            <Link href="/redefinir-senha" className="flex items-center justify-between hover:opacity-80 transition-opacity">
              <div>
                <p className="text-sm font-medium text-white">Alterar senha</p>
                <p className="text-xs text-ocean-400/60 mt-0.5">
                  Confirmação pelo e-mail da conta; encerra as sessões nos outros aparelhos
                </p>
              </div>
              <span className="text-ocean-400" aria-hidden>›</span>
            </Link>
          </div>
        </section>

        {/* Piscinas */}
        <section>
          <h2 className="text-xs font-semibold text-ocean-400 uppercase tracking-wider mb-2">
            Piscinas
          </h2>
          <Link href="/piscinas" className="glass p-4 flex items-center justify-between hover:bg-white/5 transition-colors">
            <div>
              <p className="text-sm font-medium text-white">Minhas piscinas</p>
              <p className="text-xs text-ocean-400/60 mt-0.5">Cadastrar, editar medidas e trocar a piscina ativa</p>
            </div>
            <span className="text-ocean-400" aria-hidden>›</span>
          </Link>
        </section>

        {/* Profissional (Fase 13) */}
        <section>
          <h2 className="text-xs font-semibold text-ocean-400 uppercase tracking-wider mb-2">
            Profissional
          </h2>
          <Link href="/pro" className="glass p-4 flex items-center justify-between hover:bg-white/5 transition-colors">
            <div>
              <p className="text-sm font-medium text-white">Área profissional</p>
              <p className="text-xs text-ocean-400/60 mt-0.5">Empresa, equipe, clientes, agenda e atendimentos em campo</p>
            </div>
            <span className="text-ocean-400" aria-hidden>›</span>
          </Link>
        </section>

        {/* Sessão */}
        <section>
          <h2 className="text-xs font-semibold text-ocean-400 uppercase tracking-wider mb-2">
            Sessão
          </h2>
          <div className="glass p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-medium text-white">Sair da conta</p>
                <p className="text-xs text-ocean-400/60 mt-0.5">
                  Encerra a sessão neste dispositivo
                </p>
              </div>
              <LogoutButton />
            </div>
          </div>
        </section>

        {/* Versão */}
        <p className="text-center text-xs text-ocean-400/30 pb-2">
          Pool Mind v0.1.0
        </p>
      </div>
    </main>
  );
}
