"use client";
import { useState } from "react";
import { requestPasswordReset, signInWithEmail, signUpWithEmail } from "./actions";

export type LoginMode = "login" | "signup" | "forgot";

const SUBMIT_LABEL: Record<LoginMode, string> = {
  login: "Entrar",
  signup: "Criar conta",
  forgot: "Enviar link para nova senha",
};

interface Props {
  /** Where to go after signing in (already sanitised on the server too) */
  next?: string;
  /** Problem to show on arrival, e.g. an expired e-mail link */
  notice?: string;
  initialMode?: LoginMode;
}

export function LoginForm({ next, notice, initialMode = "login" }: Props) {
  const [mode, setMode] = useState<LoginMode>(initialMode);
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<{ error?: string; message?: string } | null>(
    notice ? { error: notice } : null
  );

  function switchMode(nextMode: LoginMode) {
    setMode(nextMode);
    setFeedback(null);
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPending(true);
    setFeedback(null);
    const data = new FormData(e.currentTarget);
    const result =
      mode === "login"
        ? await signInWithEmail(data)
        : mode === "signup"
          ? await signUpWithEmail(data)
          : await requestPasswordReset(data);
    if (result) setFeedback(result);
    setPending(false);
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      {next && <input type="hidden" name="next" value={next} />}
      {mode === "forgot" && (
        <p className="text-sm text-ocean-300">
          Informe o e-mail da conta. Enviaremos um link para você criar uma nova senha.
        </p>
      )}
      <label htmlFor="login-email" className="sr-only">E-mail</label>
      <input
        id="login-email"
        type="email"
        name="email"
        placeholder="seu@email.com"
        required
        autoComplete="username"
        spellCheck={false}
        className="glass px-4 py-3 text-white placeholder-ocean-400/60 outline-none focus:ring-1 focus:ring-ocean-500 rounded-xl"
      />
      {mode !== "forgot" && (
        <>
          <label htmlFor="login-password" className="sr-only">Senha</label>
          <input
            id="login-password"
            type="password"
            name="password"
            placeholder="Senha"
            required
            // Login: the password manager fills the saved one; signup: it suggests a strong one
            autoComplete={mode === "login" ? "current-password" : "new-password"}
            minLength={6}
            className="glass px-4 py-3 text-white placeholder-ocean-400/60 outline-none focus:ring-1 focus:ring-ocean-500 rounded-xl"
          />
        </>
      )}

      {feedback?.error && (
        <p role="alert" className="text-sm text-status-danger bg-status-danger/10 px-3 py-2 rounded-lg">
          {feedback.error}
        </p>
      )}
      {feedback?.message && (
        <p role="status" className="text-sm text-status-ok bg-status-ok/10 px-3 py-2 rounded-lg">
          {feedback.message}
        </p>
      )}

      <button
        type="submit"
        disabled={pending}
        aria-busy={pending}
        className="bg-ocean-700 hover:bg-ocean-600 disabled:opacity-50 text-white font-semibold py-3 rounded-xl transition-colors"
      >
        {pending ? "Aguarde..." : SUBMIT_LABEL[mode]}
      </button>

      {mode === "login" && (
        <button
          type="button"
          onClick={() => switchMode("forgot")}
          className="text-sm text-ocean-400 hover:text-ocean-300 transition-colors"
        >
          Esqueci minha senha
        </button>
      )}
      <button
        type="button"
        onClick={() => switchMode(mode === "login" ? "signup" : "login")}
        className="text-sm text-ocean-400 hover:text-ocean-300 transition-colors"
      >
        {mode === "login" ? "Não tem conta? Criar agora" : mode === "signup" ? "Já tenho conta" : "Voltar para o login"}
      </button>
    </form>
  );
}
