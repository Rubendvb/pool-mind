"use client";
import { useState } from "react";
import { sendPasswordResetLink } from "./actions";

/** Without a recovery link, the password change starts with an e-mail to the account */
export function SendResetLinkButton({ email }: { email: string | null }) {
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<{ error?: string; message?: string } | null>(null);

  async function handleClick() {
    setPending(true);
    setFeedback(null);
    setFeedback(await sendPasswordResetLink());
    setPending(false);
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-ocean-300">
        Por segurança, a troca de senha é confirmada pelo e-mail
        {email ? <> <strong className="text-white">{email}</strong></> : null}. Enviaremos um link; abra-o neste
        navegador.
      </p>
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
        type="button"
        onClick={handleClick}
        disabled={pending}
        aria-busy={pending}
        className="bg-ocean-700 hover:bg-ocean-600 disabled:opacity-50 text-white font-semibold py-3 rounded-xl transition-colors"
      >
        {pending ? "Enviando..." : "Enviar link para o meu e-mail"}
      </button>
    </div>
  );
}
