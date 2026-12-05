"use client";
import { useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { deletePool } from "@/app/(app)/piscinas/actions";

/** Irreversible: deletes the pool and its measurement history. Requires typing the name. */
export function DeletePoolButton({ poolId, poolName }: { poolId: string; poolName: string }) {
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleConfirm() {
    if (pending) return;
    setPending(true);
    setError(null);
    // On success the action redirects to /piscinas
    const result = await deletePool(poolId, confirm);
    if (result?.error) {
      setError(result.error);
      setPending(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => { setConfirm(""); setError(null); setOpen(true); }}
        className="w-full py-3 rounded-xl text-sm font-semibold text-status-danger border border-status-danger/30 hover:bg-status-danger/10 transition-colors"
      >
        Excluir piscina
      </button>

      <Modal open={open} onClose={() => { if (!pending) setOpen(false); }} title="Excluir piscina?">
        <p className="text-sm text-ocean-300">
          Isso apaga <strong className="text-white">{poolName}</strong> com todo o histórico de medições e as tarefas dela. Esta ação não pode ser desfeita.
        </p>
        <label htmlFor="confirm-pool-name" className="text-xs text-ocean-400 font-medium mt-4 block">
          Digite o nome da piscina para confirmar
        </label>
        <input
          id="confirm-pool-name"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          placeholder={poolName}
          autoComplete="off"
          className="glass px-3 py-2.5 text-white placeholder-ocean-400/40 outline-none focus:ring-1 focus:ring-status-danger rounded-xl text-sm w-full mt-1"
        />
        {error && <p role="alert" className="text-xs text-status-danger mt-2">{error}</p>}
        <div className="flex gap-3 justify-end mt-6">
          <button
            onClick={() => setOpen(false)}
            disabled={pending}
            className="px-4 py-2 rounded-xl text-sm font-medium text-ocean-300 hover:text-white hover:bg-white/10 disabled:opacity-40 transition-all"
          >
            Cancelar
          </button>
          <button
            onClick={handleConfirm}
            disabled={pending || confirm.trim() !== poolName.trim()}
            aria-busy={pending}
            className="px-4 py-2 rounded-xl text-sm font-semibold bg-status-danger/80 hover:bg-status-danger text-white disabled:opacity-40 transition-all"
          >
            {pending ? "Excluindo..." : "Excluir definitivamente"}
          </button>
        </div>
      </Modal>
    </>
  );
}
