"use client";
import { useState } from "react";
import { createTeamInvitation } from "@/app/(app)/pro/equipe/actions";
import { useToast } from "@/components/ui/Toast";
import { ROLE_HINT, ROLE_LABEL, teamInviteUrl, whatsappTeamInviteUrl, type TeamInviteRole } from "@/lib/fieldService";
import { formatDateTimeBR } from "@/lib/utils/date";
import { primaryButton } from "./styles";

/** Single-use team invitation link (7 days). Only the owner can invite admins. */
export function TeamInviteCreator({ orgId, orgName, canInviteAdmin }: { orgId: string; orgName: string; canInviteAdmin: boolean }) {
  const roles: TeamInviteRole[] = canInviteAdmin ? ["technician", "admin"] : ["technician"];
  const [role, setRole] = useState<TeamInviteRole>("technician");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState<{ url: string; expiresAt: string } | null>(null);
  const { toast } = useToast();

  async function create() {
    setPending(true);
    setError(null);
    const result = await createTeamInvitation(orgId, role);
    setPending(false);
    if ("error" in result && result.error) return setError(result.error);
    if ("token" in result && result.token) {
      setLink({ url: teamInviteUrl(window.location.origin, result.token), expiresAt: result.expiresAt });
    }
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
    <section className="glass p-4 flex flex-col gap-3" aria-labelledby="team-invite-title">
      <h2 id="team-invite-title" className="text-sm font-semibold text-white">Convidar para a equipe</h2>
      <fieldset className="flex flex-col gap-2" disabled={pending}>
        <legend className="text-xs text-ocean-400 mb-1">Papel na empresa</legend>
        {roles.map((r) => (
          <label
            key={r}
            className={`flex gap-3 items-start p-3 rounded-xl border cursor-pointer transition-colors ${
              role === r ? "border-ocean-500 bg-ocean-500/10" : "border-white/10 hover:bg-white/5"
            }`}
          >
            <input
              type="radio"
              name="team-role"
              value={r}
              checked={role === r}
              onChange={() => { setRole(r); setLink(null); }}
              className="mt-1 accent-ocean-500"
            />
            <span>
              <span className="text-sm text-white font-medium block">{ROLE_LABEL[r]}</span>
              <span className="text-xs text-ocean-400">{ROLE_HINT[r]}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <p className="text-[11px] text-ocean-400/80">
        Clientes não entram na equipe: para o cliente acompanhar a piscina dele, use “Compartilhar” na página da piscina
        (só leitura).
      </p>
      {error && <p role="alert" className="text-xs text-status-danger">{error}</p>}
      {link ? (
        <div className="flex flex-col gap-2" role="status">
          <label htmlFor="team-invite-link" className="text-xs text-ocean-400">
            Link ({ROLE_LABEL[role].toLowerCase()}) — vale para 1 pessoa até {formatDateTimeBR(link.expiresAt)}
          </label>
          <input
            id="team-invite-link"
            readOnly
            value={link.url}
            onFocus={(e) => e.currentTarget.select()}
            className="glass px-3 py-2.5 text-white text-xs rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ocean-500"
          />
          <p className="text-[11px] text-status-warning"><span aria-hidden>⚠ </span>Copie agora: o link não é exibido de novo.</p>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={copy} className="py-2.5 rounded-xl text-sm font-semibold bg-ocean-700 hover:bg-ocean-600 text-white">
              Copiar link
            </button>
            <a
              href={whatsappTeamInviteUrl(orgName, role, link.url)}
              target="_blank"
              rel="noopener noreferrer"
              className="py-2.5 rounded-xl text-sm font-semibold text-center border border-status-ok/40 text-status-ok hover:bg-status-ok/10"
            >
              Enviar no WhatsApp
            </a>
          </div>
          <button type="button" onClick={() => setLink(null)} className="text-xs text-ocean-400 underline self-center">
            Criar outro convite
          </button>
        </div>
      ) : (
        <button type="button" onClick={create} disabled={pending} aria-busy={pending} className={primaryButton}>
          {pending ? "Gerando…" : "Gerar link de convite"}
        </button>
      )}
    </section>
  );
}
