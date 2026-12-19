import { LoginForm } from "./LoginForm";
import { safeNextPath } from "@/lib/sharing";

// ?erro= set by /auth/callback when an e-mail link fails
const LINK_ERRORS: Record<string, string> = {
  link_senha:
    "O link para criar uma nova senha expirou, já foi usado ou foi aberto em outro navegador. Peça um novo abaixo.",
  link:
    "Não foi possível validar o link do e-mail (expirado, já usado ou aberto em outro navegador). Se você acabou de confirmar o cadastro, entre com sua senha.",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; erro?: string }>;
}) {
  const params = await searchParams;
  const next = safeNextPath(params.next);
  const invited = next.startsWith("/convite/");
  const notice = params.erro && Object.hasOwn(LINK_ERRORS, params.erro) ? LINK_ERRORS[params.erro] : undefined;
  return (
    <main className="min-h-dvh flex items-center justify-center px-6">
      <div className="w-full max-w-sm flex flex-col gap-8">
        <div className="text-center">
          <span className="text-5xl">🌊</span>
          <h1 className="text-3xl font-bold text-white mt-3">Pool Mind</h1>
          <p className="text-ocean-400 mt-1 text-sm">
            Controle inteligente da sua piscina
          </p>
        </div>
        <div className="glass-strong p-6">
          {invited && (
            <p role="status" className="text-xs text-ocean-300 bg-ocean-500/10 px-3 py-2 rounded-lg mb-4">
              Entre ou crie sua conta para aceitar o convite da piscina.
            </p>
          )}
          <LoginForm
            next={next === "/" ? undefined : next}
            notice={notice}
            initialMode={params.erro === "link_senha" ? "forgot" : "login"}
          />
        </div>
      </div>
    </main>
  );
}
