"use client";
import { useState } from "react";
import { createInvitation } from "@/app/(app)/piscinas/[id]/compartilhar/actions";
import { useToast } from "@/components/ui/Toast";
import {
  inviteUrl,
  PERMISSION_HINT,
  PERMISSION_LABEL,
  SHARE_PERMISSIONS,
  whatsappInviteUrl,
  type SharePermission,
} from "@/lib/sharing";
import { formatDateTimeBR } from "@/lib/utils/date";

/** Creates a single-use invitation link and shows it once (only its hash is stored). */
export function InviteCreator({ poolId, poolName }: { poolId: string; poolName: string }) {
  const [permission, setPermission] = useState<SharePermission>("write");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState<{ url: string; expiresAt: string } | null>(null);
  const { toast } = useToast();

  async function create() {
    setPending(true);
    setError(null);
    const result = await createInvitation(poolId, permission);
    setPending(false);
    if (result.error || !result.token || !result.expiresAt) {
      setError(result.error ?? "Não foi possível criar o convite");
      return;
    }
    setLink({ url: inviteUrl(window.location.origin, result.token), expiresAt: result.expiresAt });
  }

  async function copy() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link.url);
      toast("Link copiado", "success");
    } catch {
      toast("Não foi possível copiar: selecione o link e copie manualmente", "error");
    }
  }

  return (
    <section className="glass p-4 flex flex-col gap-3" aria-labelledby="invite-title">
      <h2 id="invite-title" className="text-sm font-semibold text-white">Convidar alguém</h2>

      <fieldset className="flex flex-col gap-2" disabled={pending}>
        <legend className="text-xs text-ocean-400 mb-1">O que a pessoa poderá fazer</legend>
        {SHARE_PERMISSIONS.slice().reverse().map((p) => (
          <label
            key={p}
            className={`flex gap-3 items-start p-3 rounded-xl border cursor-pointer transition-colors ${
              permission === p ? "border-ocean-500 bg-ocean-500/10" : "border-white/10 hover:bg-white/5"
            }`}
          >
            <input
              type="radio"
              name="permission"
              value={p}
              checked={permission === p}
              onChange={() => { setPermission(p); setLink(null); }}
              className="mt-1 accent-ocean-500"
            />
            <span>
              <span className="text-sm text-white font-medium block">{PERMISSION_LABEL[p]}</span>
              <span className="text-xs text-ocean-400">{PERMISSION_HINT[p]}</span>
            </span>
          </label>
        ))}
      </fieldset>

      {error && <p role="alert" className="text-xs text-status-danger">{error}</p>}

      {link ? (
        <div className="flex flex-col gap-2" role="status">
          <label htmlFor="invite-link" className="text-xs text-ocean-400">
            Link de convite ({PERMISSION_LABEL[permission].toLowerCase()}) — vale para 1 pessoa até {formatDateTimeBR(link.expiresAt)}
          </label>
          <input
            id="invite-link"
            readOnly
            value={link.url}
            onFocus={(e) => e.currentTarget.select()}
            className="glass px-3 py-2.5 text-white text-xs rounded-xl outline-none focus:ring-1 focus:ring-ocean-500"
          />
          <p className="text-[11px] text-status-warning">
            <span aria-hidden>⚠ </span>Copie agora: por segurança o link não é exibido de novo.
          </p>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={copy}
              className="py-2.5 rounded-xl text-sm font-semibold bg-ocean-700 hover:bg-ocean-600 text-white transition-colors"
            >
              Copiar link
            </button>
            <a
              href={whatsappInviteUrl(poolName, link.url)}
              target="_blank"
              rel="noopener noreferrer"
              className="py-2.5 rounded-xl text-sm font-semibold text-center border border-status-ok/40 text-status-ok hover:bg-status-ok/10 transition-colors"
            >
              Enviar no WhatsApp
            </a>
          </div>
          <button type="button" onClick={() => setLink(null)} className="text-xs text-ocean-400 underline self-center">
            Criar outro convite
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={create}
          disabled={pending}
          aria-busy={pending}
          className="py-3 rounded-xl text-sm font-semibold bg-ocean-700 hover:bg-ocean-600 disabled:opacity-50 text-white transition-colors"
        >
          {pending ? "Gerando…" : "Gerar link de convite"}
        </button>
      )}
    </section>
  );
}
