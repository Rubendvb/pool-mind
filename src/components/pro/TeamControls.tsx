"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { removeTeamMember, revokeTeamInvitation, setMemberRole } from "@/app/(app)/pro/equipe/actions";
import { renameCompany } from "@/app/(app)/pro/actions";
import { acceptTeamInvitation } from "@/app/(app)/pro/convite/[token]/actions";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { ROLE_LABEL, TEAM_INVITE_ROLES, type TeamInviteRole } from "@/lib/fieldService";
import { inputClass, labelClass, primaryButton, selectOptionStyle } from "./styles";

/** Role select (owner only) and remove button for a team member */
export function MemberRoleControls({
  orgId,
  userId,
  email,
  role,
  canChangeRole,
  canRemove,
}: {
  orgId: string;
  userId: string;
  email: string;
  role: TeamInviteRole;
  canChangeRole: boolean;
  canRemove: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [confirm, setConfirm] = useState(false);
  const { toast } = useToast();

  return (
    <div className="flex items-center gap-2">
      {canChangeRole && (
        <>
          <label htmlFor={`role-${userId}`} className="sr-only">Papel de {email}</label>
          <select
            id={`role-${userId}`}
            defaultValue={role}
            disabled={pending}
            onChange={(e) => {
              const value = e.target.value;
              startTransition(async () => {
                const result = await setMemberRole(orgId, userId, value);
                toast(result?.error ?? "Papel atualizado", result?.error ? "error" : "success");
              });
            }}
            className="text-xs text-ocean-200 bg-transparent border border-white/10 rounded-lg px-2 py-1 outline-none focus-visible:ring-2 focus-visible:ring-ocean-500 disabled:opacity-50"
          >
            {TEAM_INVITE_ROLES.map((r) => (
              <option key={r} value={r} style={selectOptionStyle}>{ROLE_LABEL[r]}</option>
            ))}
          </select>
        </>
      )}
      {canRemove && (
        <button
          type="button"
          onClick={() => setConfirm(true)}
          disabled={pending}
          aria-label={`Remover ${email} da equipe`}
          className="text-xs px-2 py-1 rounded-lg text-status-danger border border-status-danger/30 hover:bg-status-danger/10 disabled:opacity-50"
        >
          Remover
        </button>
      )}
      <Modal open={confirm} onClose={() => setConfirm(false)} title="Remover da equipe?">
        <p className="text-sm text-ocean-300">
          <strong className="text-white">{email}</strong> deixa de ver clientes, piscinas e agenda da empresa. Os
          atendimentos em aberto atribuídos a essa pessoa ficam sem técnico; o histórico continua.
        </p>
        <div className="flex gap-3 justify-end mt-6">
          <button type="button" onClick={() => setConfirm(false)} className="px-4 py-2 rounded-xl text-sm text-ocean-300 hover:bg-white/10">
            Cancelar
          </button>
          <button
            type="button"
            onClick={() =>
              startTransition(async () => {
                const result = await removeTeamMember(orgId, userId);
                setConfirm(false);
                toast(result && "error" in result && result.error ? result.error : "Removido(a) da equipe", result && "error" in result && result.error ? "error" : "success");
              })
            }
            disabled={pending}
            className="px-4 py-2 rounded-xl text-sm font-semibold bg-status-danger/80 hover:bg-status-danger text-white disabled:opacity-50"
          >
            Remover
          </button>
        </div>
      </Modal>
    </div>
  );
}

/** Leave the company (anyone but the owner) */
export function LeaveCompanyButton({ orgId, userId, orgName }: { orgId: string; userId: string; orgName: string }) {
  const [pending, startTransition] = useTransition();
  const [confirm, setConfirm] = useState(false);
  const router = useRouter();
  const { toast } = useToast();
  return (
    <>
      <button type="button" onClick={() => setConfirm(true)} className="text-xs text-status-danger underline self-center">
        Sair da empresa
      </button>
      <Modal open={confirm} onClose={() => setConfirm(false)} title={`Sair de ${orgName}?`}>
        <p className="text-sm text-ocean-300">Você deixa de ver os clientes, piscinas e agenda da empresa.</p>
        <div className="flex gap-3 justify-end mt-6">
          <button type="button" onClick={() => setConfirm(false)} className="px-4 py-2 rounded-xl text-sm text-ocean-300 hover:bg-white/10">
            Cancelar
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                const result = await removeTeamMember(orgId, userId);
                setConfirm(false);
                if (result && "error" in result && result.error) return toast(result.error, "error");
                toast("Você saiu da empresa");
                router.push("/pro");
              })
            }
            className="px-4 py-2 rounded-xl text-sm font-semibold bg-status-danger/80 hover:bg-status-danger text-white disabled:opacity-50"
          >
            Sair
          </button>
        </div>
      </Modal>
    </>
  );
}

export function RevokeTeamInvitationButton({ orgId, invitationId }: { orgId: string; invitationId: string }) {
  const [pending, startTransition] = useTransition();
  const { toast } = useToast();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const result = await revokeTeamInvitation(orgId, invitationId);
          toast(result?.error ?? "Convite cancelado", result?.error ? "error" : "success");
        })
      }
      className="text-xs px-2 py-1 rounded-lg text-ocean-300 border border-white/10 hover:bg-white/5 disabled:opacity-50"
    >
      Cancelar
    </button>
  );
}

export function RenameCompanyForm({ orgId, name }: { orgId: string; name: string }) {
  const [pending, setPending] = useState(false);
  const { toast } = useToast();
  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPending(true);
    const result = await renameCompany(orgId, new FormData(e.currentTarget));
    setPending(false);
    toast(result?.error ?? "Nome atualizado", result?.error ? "error" : "success");
  }
  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-1" aria-label="Nome da empresa">
      <label htmlFor="rename-company" className={labelClass}>Nome da empresa</label>
      <div className="flex gap-2">
        <input id="rename-company" name="name" defaultValue={name} required maxLength={120} autoComplete="organization" className={inputClass} />
        <button type="submit" disabled={pending} aria-busy={pending} className={`${primaryButton} py-2.5`}>
          Salvar
        </button>
      </div>
    </form>
  );
}

export function AcceptTeamInviteButton({ token }: { token: string }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  const { toast } = useToast();
  async function accept() {
    setPending(true);
    setError(null);
    const result = await acceptTeamInvitation(token);
    if ("error" in result && result.error) {
      setError(result.error);
      setPending(false);
      return;
    }
    toast("Bem-vindo(a) à equipe!");
    router.push("/pro");
  }
  return (
    <div className="flex flex-col gap-2">
      {error && <p role="alert" className="text-xs text-status-danger">{error}</p>}
      <button type="button" onClick={accept} disabled={pending} aria-busy={pending} className={primaryButton}>
        {pending ? "Entrando…" : "Entrar na equipe"}
      </button>
    </div>
  );
}
