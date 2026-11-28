"use client";
import { useState, useTransition } from "react";
import { removeMember, revokeInvitation, updateMemberPermission } from "@/app/(app)/piscinas/[id]/compartilhar/actions";
import { leavePool } from "@/app/(app)/piscinas/actions";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { PERMISSION_LABEL, SHARE_PERMISSIONS, type SharePermission } from "@/lib/sharing";

/** Permission select + remove for a person invited to the pool */
export function MemberControls({
  poolId,
  memberId,
  email,
  permission,
}: {
  poolId: string;
  memberId: string;
  email: string;
  permission: SharePermission;
}) {
  const [pending, startTransition] = useTransition();
  const [confirm, setConfirm] = useState(false);
  const { toast } = useToast();

  return (
    <div className="flex items-center gap-2">
      <label htmlFor={`perm-${memberId}`} className="sr-only">Permissão de {email}</label>
      <select
        id={`perm-${memberId}`}
        defaultValue={permission}
        disabled={pending}
        onChange={(e) => {
          const value = e.target.value;
          startTransition(async () => {
            const result = await updateMemberPermission(poolId, memberId, value);
            toast(result?.error ?? "Permissão atualizada", result?.error ? "error" : "success");
          });
        }}
        className="text-xs text-ocean-200 bg-transparent border border-white/10 rounded-lg px-2 py-1 outline-none focus:ring-1 focus:ring-ocean-500 disabled:opacity-50"
      >
        {SHARE_PERMISSIONS.map((p) => (
          <option key={p} value={p} style={{ background: "#03045e" }}>
            {PERMISSION_LABEL[p]}
          </option>
        ))}
      </select>
      <button
        type="button"
        onClick={() => setConfirm(true)}
        disabled={pending}
        aria-label={`Remover ${email}`}
        className="text-xs px-2 py-1 rounded-lg text-status-danger border border-status-danger/30 hover:bg-status-danger/10 disabled:opacity-50"
      >
        Remover
      </button>
      <Modal open={confirm} onClose={() => setConfirm(false)} title="Remover acesso?">
        <p className="text-sm text-ocean-300">
          <strong className="text-white">{email}</strong> deixa de ver esta piscina. O que a pessoa já registrou
          (medições, aplicações, manutenções) continua no histórico.
        </p>
        <div className="flex gap-3 justify-end mt-6">
          <button onClick={() => setConfirm(false)} className="px-4 py-2 rounded-xl text-sm text-ocean-300 hover:bg-white/10">
            Cancelar
          </button>
          <button
            onClick={() =>
              startTransition(async () => {
                const result = await removeMember(poolId, memberId);
                setConfirm(false);
                toast(result?.error ?? "Acesso removido", result?.error ? "error" : "success");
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

export function RevokeInvitationButton({ poolId, invitationId }: { poolId: string; invitationId: string }) {
  const [pending, startTransition] = useTransition();
  const { toast } = useToast();
  return (
    <button
      type="button"
      disabled={pending}
      aria-busy={pending}
      onClick={() =>
        startTransition(async () => {
          const result = await revokeInvitation(poolId, invitationId);
          toast(result?.error ?? "Convite cancelado", result?.error ? "error" : "success");
        })
      }
      className="text-xs px-2 py-1 rounded-lg text-ocean-300 border border-white/10 hover:bg-white/10 disabled:opacity-50"
    >
      Cancelar
    </button>
  );
}

/** For a member of a shared pool: stop seeing it */
export function LeavePoolButton({ poolId, poolName }: { poolId: string; poolName: string }) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function leave() {
    setPending(true);
    setError(null);
    // On success the action redirects to /piscinas
    const result = await leavePool(poolId);
    if (result?.error) {
      setError(result.error);
      setPending(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => { setError(null); setOpen(true); }}
        className="w-full py-3 rounded-xl text-sm font-semibold text-status-danger border border-status-danger/30 hover:bg-status-danger/10 transition-colors"
      >
        Sair desta piscina
      </button>
      <Modal open={open} onClose={() => { if (!pending) setOpen(false); }} title="Sair da piscina?">
        <p className="text-sm text-ocean-300">
          Você deixa de ver <strong className="text-white">{poolName}</strong>. Para voltar, precisará de um novo convite.
        </p>
        {error && <p role="alert" className="text-xs text-status-danger mt-2">{error}</p>}
        <div className="flex gap-3 justify-end mt-6">
          <button
            onClick={() => setOpen(false)}
            disabled={pending}
            className="px-4 py-2 rounded-xl text-sm text-ocean-300 hover:bg-white/10 disabled:opacity-40"
          >
            Cancelar
          </button>
          <button
            onClick={leave}
            disabled={pending}
            aria-busy={pending}
            className="px-4 py-2 rounded-xl text-sm font-semibold bg-status-danger/80 hover:bg-status-danger text-white disabled:opacity-50"
          >
            {pending ? "Saindo…" : "Sair"}
          </button>
        </div>
      </Modal>
    </>
  );
}
