"use client";
import { useState } from "react";
import { acceptInvitation } from "@/app/(app)/convite/[token]/actions";

export function AcceptInviteButton({ token }: { token: string }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function accept() {
    setPending(true);
    setError(null);
    // On success the action opens the pool and redirects to the dashboard
    const result = await acceptInvitation(token);
    if (result?.error) {
      setError(result.error);
      setPending(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      {error && <p role="alert" className="text-xs text-status-danger">{error}</p>}
      <button
        type="button"
        onClick={accept}
        disabled={pending}
        aria-busy={pending}
        className="py-3 rounded-xl text-sm font-semibold bg-ocean-700 hover:bg-ocean-600 disabled:opacity-50 text-white transition-colors"
      >
        {pending ? "Aceitando…" : "Aceitar convite"}
      </button>
    </div>
  );
}
