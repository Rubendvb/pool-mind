"use client";

// error.message is not shown: in production Next.js replaces server errors with a
// generic English text, and a client error can carry internal details. The digest
// matches the server log entry, so it is what a support request needs.
export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="pb-24 max-w-lg mx-auto w-full px-4 py-16 flex flex-col items-center gap-4">
      <span className="text-5xl" aria-hidden>⚠️</span>
      <div className="text-center">
        <h1 className="text-base font-semibold text-white">Algo deu errado</h1>
        <p className="text-sm text-ocean-400 mt-1">
          Não foi possível carregar esta página. Verifique a conexão e tente de novo.
        </p>
        {error.digest && (
          <p className="text-xs text-ocean-400/60 mt-2">
            Código do erro: <code className="select-all">{error.digest}</code>
          </p>
        )}
      </div>
      <button
        onClick={reset}
        className="glass px-5 py-2.5 text-sm font-semibold text-ocean-300 hover:text-white rounded-xl transition-colors"
      >
        Tentar novamente
      </button>
    </main>
  );
}
