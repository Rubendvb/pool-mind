"use client";
import { useId, useState } from "react";
import Link from "next/link";
import { updatePassword } from "./actions";

const inputClass =
  "glass px-4 py-3 text-white placeholder-ocean-400/60 outline-none focus:ring-1 focus:ring-ocean-500 rounded-xl";

/** `email`: the account, so the password manager saves the new password for it */
export function NewPasswordForm({ email }: { email: string | null }) {
  const id = useId();
  const [pending, setPending] = useState(false);
  const [show, setShow] = useState(false);
  const [feedback, setFeedback] = useState<{ error?: string; message?: string } | null>(null);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    setPending(true);
    setFeedback(null);
    const result = await updatePassword(new FormData(form));
    setFeedback(result);
    if ("message" in result) form.reset();
    setPending(false);
  }

  if (feedback?.message) {
    return (
      <div className="flex flex-col gap-4">
        <p role="status" className="text-sm text-status-ok bg-status-ok/10 px-3 py-2 rounded-lg">
          {feedback.message}
        </p>
        <Link
          href="/"
          className="bg-ocean-700 hover:bg-ocean-600 text-white font-semibold py-3 rounded-xl transition-colors text-center"
        >
          Ir para o Pool Mind
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      {email && (
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-account`} className="text-xs text-ocean-400 font-medium">Conta</label>
          <input
            id={`${id}-account`}
            name="username"
            type="email"
            value={email}
            readOnly
            autoComplete="username"
            className={`${inputClass} text-ocean-300`}
          />
        </div>
      )}
      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-password`} className="text-xs text-ocean-400 font-medium">Nova senha</label>
        <input
          id={`${id}-password`}
          name="password"
          type={show ? "text" : "password"}
          required
          minLength={6}
          maxLength={72}
          // The password manager suggests a strong one and saves it
          autoComplete="new-password"
          enterKeyHint="done"
          aria-describedby={`${id}-hint`}
          className={inputClass}
        />
        <p id={`${id}-hint`} className="text-[11px] text-ocean-400/70">Mínimo de 6 caracteres.</p>
      </div>
      <label className="flex items-center gap-2 text-sm text-ocean-300">
        <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} className="accent-ocean-500" />
        Mostrar senha
      </label>

      {feedback?.error && (
        <p role="alert" className="text-sm text-status-danger bg-status-danger/10 px-3 py-2 rounded-lg">
          {feedback.error}
        </p>
      )}

      <button
        type="submit"
        disabled={pending}
        aria-busy={pending}
        className="bg-ocean-700 hover:bg-ocean-600 disabled:opacity-50 text-white font-semibold py-3 rounded-xl transition-colors"
      >
        {pending ? "Salvando..." : "Salvar nova senha"}
      </button>
    </form>
  );
}
