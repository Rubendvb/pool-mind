import { LoginForm } from "./LoginForm";
import { safeNextPath } from "@/lib/sharing";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNextPath((await searchParams).next);
  const invited = next.startsWith("/convite/");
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
          <LoginForm next={next === "/" ? undefined : next} />
        </div>
      </div>
    </main>
  );
}
