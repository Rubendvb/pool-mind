"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  createClientRecord,
  createProperty,
  linkPoolToProperty,
  setClientArchived,
  updateClientRecord,
  updateProperty,
} from "@/app/(app)/pro/clientes/actions";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import type { Client, Property } from "@/lib/supabase/queries/fieldService";
import { inputClass, labelClass, primaryButton, secondaryButton, selectOptionStyle } from "./styles";

type Result = { error?: string; id?: string } | undefined | void;

/** Modal form shell: submits, shows the first server error and toasts on success */
function useModalForm(onSubmit: (fd: FormData) => Promise<Result>, success: string, after?: (r: Result) => void) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { toast } = useToast();

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPending(true);
    setError(null);
    const result = await onSubmit(new FormData(e.currentTarget));
    setPending(false);
    if (result && result.error) return setError(result.error);
    setOpen(false);
    toast(success);
    after?.(result);
  }
  return { open, setOpen, pending, error, handleSubmit };
}

function ClientFields({ client }: { client?: Client }) {
  return (
    <>
      <div className="flex flex-col gap-1">
        <label htmlFor="client-name" className={labelClass}>Nome <span aria-hidden>*</span></label>
        <input id="client-name" name="name" required maxLength={120} autoComplete="off" defaultValue={client?.name} className={inputClass} />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="client-phone" className={labelClass}>Telefone / WhatsApp</label>
        <input id="client-phone" name="phone" type="tel" inputMode="tel" maxLength={40} autoComplete="off" defaultValue={client?.phone ?? ""} aria-describedby="client-phone-hint" className={inputClass} />
        <span id="client-phone-hint" className="text-[11px] text-ocean-400/70">Com DDD. Usado para enviar o relatório.</span>
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="client-email" className={labelClass}>E-mail</label>
        <input id="client-email" name="email" type="email" maxLength={200} autoComplete="off" autoCapitalize="none" spellCheck={false} defaultValue={client?.email ?? ""} className={inputClass} />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="client-document" className={labelClass}>CPF/CNPJ</label>
        <input id="client-document" name="document" inputMode="numeric" maxLength={40} autoComplete="off" defaultValue={client?.document ?? ""} className={inputClass} />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="client-notes" className={labelClass}>Observações</label>
        <textarea id="client-notes" name="notes" rows={3} maxLength={2000} defaultValue={client?.notes ?? ""} className={inputClass} />
      </div>
    </>
  );
}

// Fields describe a customer (not the user): autocomplete is off so the
// browser doesn't fill in the technician's own name, phone and address.

export function NewClientButton({ orgId }: { orgId: string }) {
  const router = useRouter();
  const f = useModalForm((fd) => createClientRecord(orgId, fd), "Cliente cadastrado", (r) => {
    if (r && r.id) router.push(`/pro/clientes/${r.id}`);
  });
  return (
    <>
      <button type="button" onClick={() => f.setOpen(true)} className={`${primaryButton} py-2 text-xs`}>+ Cliente</button>
      <Modal open={f.open} onClose={() => f.setOpen(false)} title="Novo cliente">
        <form onSubmit={f.handleSubmit} className="flex flex-col gap-3">
          <ClientFields />
          {f.error && <p role="alert" className="text-xs text-status-danger">{f.error}</p>}
          <button type="submit" disabled={f.pending} aria-busy={f.pending} className={primaryButton}>
            {f.pending ? "Salvando…" : "Cadastrar cliente"}
          </button>
        </form>
      </Modal>
    </>
  );
}

export function EditClientButton({ client }: { client: Client }) {
  const f = useModalForm((fd) => updateClientRecord(client.id, fd), "Cliente atualizado");
  return (
    <>
      <button type="button" onClick={() => f.setOpen(true)} className={`${secondaryButton} py-2 text-xs`}>Editar</button>
      <Modal open={f.open} onClose={() => f.setOpen(false)} title="Editar cliente">
        <form onSubmit={f.handleSubmit} className="flex flex-col gap-3">
          <ClientFields client={client} />
          {f.error && <p role="alert" className="text-xs text-status-danger">{f.error}</p>}
          <button type="submit" disabled={f.pending} aria-busy={f.pending} className={primaryButton}>
            {f.pending ? "Salvando…" : "Salvar alterações"}
          </button>
        </form>
      </Modal>
    </>
  );
}

export function ArchiveClientButton({ clientId, archived }: { clientId: string; archived: boolean }) {
  const [pending, startTransition] = useTransition();
  const { toast } = useToast();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const result = await setClientArchived(clientId, !archived);
          toast(result?.error ?? (archived ? "Cliente reativado" : "Cliente arquivado"), result?.error ? "error" : "success");
        })
      }
      className="text-xs text-ocean-400 underline disabled:opacity-50"
    >
      {archived ? "Reativar cliente" : "Arquivar cliente"}
    </button>
  );
}

function PropertyFields({ property }: { property?: Property }) {
  return (
    <>
      <div className="flex flex-col gap-1">
        <label htmlFor="property-label" className={labelClass}>Nome do imóvel <span aria-hidden>*</span></label>
        <input id="property-label" name="label" required maxLength={120} autoComplete="off" placeholder="Ex.: Casa de praia" defaultValue={property?.label} className={inputClass} />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="property-address" className={labelClass}>Endereço</label>
        <textarea id="property-address" name="address" rows={2} maxLength={300} autoComplete="off" defaultValue={property?.address ?? ""} className={inputClass} />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="property-notes" className={labelClass}>Observações de acesso</label>
        <textarea id="property-notes" name="notes" rows={2} maxLength={2000} aria-describedby="property-notes-hint" defaultValue={property?.notes ?? ""} className={inputClass} />
        <span id="property-notes-hint" className="text-[11px] text-ocean-400/70">
          Ex.: portaria, horário, cachorro. Não guarde senhas aqui: a equipe toda vê.
        </span>
      </div>
    </>
  );
}

export function NewPropertyButton({ clientId }: { clientId: string }) {
  const f = useModalForm((fd) => createProperty(clientId, fd), "Imóvel cadastrado");
  return (
    <>
      <button type="button" onClick={() => f.setOpen(true)} className={`${secondaryButton} py-2 text-xs`}>+ Imóvel</button>
      <Modal open={f.open} onClose={() => f.setOpen(false)} title="Novo imóvel">
        <form onSubmit={f.handleSubmit} className="flex flex-col gap-3">
          <PropertyFields />
          {f.error && <p role="alert" className="text-xs text-status-danger">{f.error}</p>}
          <button type="submit" disabled={f.pending} aria-busy={f.pending} className={primaryButton}>
            {f.pending ? "Salvando…" : "Cadastrar imóvel"}
          </button>
        </form>
      </Modal>
    </>
  );
}

export function EditPropertyButton({ property }: { property: Property }) {
  const f = useModalForm((fd) => updateProperty(property.id, fd), "Imóvel atualizado");
  return (
    <>
      <button type="button" onClick={() => f.setOpen(true)} className="text-xs text-ocean-400 underline">Editar</button>
      <Modal open={f.open} onClose={() => f.setOpen(false)} title="Editar imóvel">
        <form onSubmit={f.handleSubmit} className="flex flex-col gap-3">
          <PropertyFields property={property} />
          {f.error && <p role="alert" className="text-xs text-status-danger">{f.error}</p>}
          <button type="submit" disabled={f.pending} aria-busy={f.pending} className={primaryButton}>
            {f.pending ? "Salvando…" : "Salvar alterações"}
          </button>
        </form>
      </Modal>
    </>
  );
}

/** Links one of the company's unlinked pools to a property */
export function LinkPoolForm({ propertyId, pools }: { propertyId: string; pools: { id: string; name: string }[] }) {
  const [pending, startTransition] = useTransition();
  const { toast } = useToast();
  if (pools.length === 0) return null;
  return (
    <form
      className="flex gap-2 items-end"
      onSubmit={(e) => {
        e.preventDefault();
        const poolId = String(new FormData(e.currentTarget).get("pool_id") ?? "");
        startTransition(async () => {
          const result = await linkPoolToProperty(poolId, propertyId);
          toast(result?.error ?? "Piscina vinculada", result?.error ? "error" : "success");
        });
      }}
    >
      <div className="flex flex-col gap-1 flex-1">
        <label htmlFor={`link-pool-${propertyId}`} className={labelClass}>Vincular piscina já cadastrada</label>
        <select id={`link-pool-${propertyId}`} name="pool_id" required className={inputClass} defaultValue="">
          <option value="" disabled style={selectOptionStyle}>Escolha…</option>
          {pools.map((p) => (
            <option key={p.id} value={p.id} style={selectOptionStyle}>{p.name}</option>
          ))}
        </select>
      </div>
      <button type="submit" disabled={pending} aria-busy={pending} className={`${secondaryButton} py-2.5`}>Vincular</button>
    </form>
  );
}

export function UnlinkPoolButton({ poolId }: { poolId: string }) {
  const [pending, startTransition] = useTransition();
  const { toast } = useToast();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const result = await linkPoolToProperty(poolId, null);
          toast(result?.error ?? "Piscina desvinculada", result?.error ? "error" : "success");
        })
      }
      className="text-[11px] text-ocean-400 underline disabled:opacity-50"
    >
      Desvincular
    </button>
  );
}
