"use client";
import {
  createContract,
  deleteContract,
  saveCostSettings,
  saveVisitFinancials,
  setContractEnd,
} from "@/app/(app)/pro/financeiro/actions";
import { Modal } from "@/components/ui/Modal";
import type { Contract, VisitCostRow } from "@/lib/erp";
import { DecimalField, Field, FormFooter } from "./FormParts";
import { inputClass, secondaryButton } from "./styles";
import { useModalForm } from "./useModalForm";

export function CostSettingsButton({
  orgId,
  settings,
}: {
  orgId: string;
  settings: { labor_cost_per_hour: number | null; visit_fixed_cost: number | null };
}) {
  const f = useModalForm((fd) => saveCostSettings(orgId, fd), "Custos padrão salvos");
  return (
    <>
      <button type="button" onClick={f.show} className={`${secondaryButton} text-xs`}>Editar custos padrão</button>
      <Modal open={f.open} onClose={f.close} title="Custos padrão">
        <form onSubmit={f.handleSubmit} className="flex flex-col gap-4">
          <p className="text-xs text-ocean-300">
            São copiados para cada atendimento quando ele termina: mudar aqui vale só para os próximos. Em branco = não informado; 0 = sem custo.
          </p>
          <DecimalField
            label="Custo da hora de trabalho (R$)"
            name="labor_cost_per_hour"
            defaultValue={settings.labor_cost_per_hour}
            hint="Multiplicado pelo tempo entre check-in e check-out."
          />
          <DecimalField
            label="Custo fixo por atendimento (R$)"
            name="visit_fixed_cost"
            defaultValue={settings.visit_fixed_cost}
            hint="Ex.: deslocamento."
          />
          <FormFooter error={f.error} pending={f.pending} label="Salvar custos padrão" />
        </form>
      </Modal>
    </>
  );
}

export function VisitFinancialsButton({ row }: { row: VisitCostRow }) {
  const f = useModalForm((fd) => saveVisitFinancials(row.visit_id, fd), "Valores salvos");
  return (
    <>
      <button type="button" onClick={f.show} className={secondaryButton}>Editar preço e custos</button>
      <Modal open={f.open} onClose={f.close} title="Preço e custos">
        <form onSubmit={f.handleSubmit} className="flex flex-col gap-4">
          <DecimalField
            label="Preço cobrado por este atendimento (R$)"
            name="price"
            defaultValue={row.price}
            hint="Só para serviço avulso. Deixe em branco se já está no contrato mensal ou em um orçamento: senão a receita conta duas vezes."
          />
          <DecimalField label="Custo da hora (R$)" name="labor_cost_per_hour" defaultValue={row.labor_cost_per_hour} hint="Em branco = não informado; 0 = sem custo." />
          <DecimalField label="Custo fixo (R$)" name="fixed_cost" defaultValue={row.fixed_cost} />
          <DecimalField label="Outros custos (R$)" name="other_cost" defaultValue={row.other_cost || null} hint="Ex.: peça, estacionamento." />
          <Field label="Observações internas" hint="Só donos e administradores veem.">
            {(p) => <textarea {...p} name="notes" rows={2} maxLength={1000} defaultValue={row.notes ?? ""} className={inputClass} />}
          </Field>
          <FormFooter error={f.error} pending={f.pending} label="Salvar valores" />
        </form>
      </Modal>
    </>
  );
}

export function NewContractButton({ clientId, today }: { clientId: string; today: string }) {
  const f = useModalForm((fd) => createContract(clientId, fd), "Contrato criado");
  return (
    <>
      <button type="button" onClick={f.show} className={`${secondaryButton} py-2 text-xs`}>+ Contrato</button>
      <Modal open={f.open} onClose={f.close} title="Novo contrato mensal">
        <form onSubmit={f.handleSubmit} className="flex flex-col gap-4">
          <Field label="Descrição" required>
            {(p) => <input {...p} name="description" required maxLength={200} placeholder="Ex.: 4 visitas por mês" className={inputClass} />}
          </Field>
          <DecimalField
            label="Valor mensal (R$)"
            name="monthly_price"
            required
            hint="Não muda depois. Para reajustar, encerre este contrato e crie outro a partir do dia seguinte."
          />
          <Field label="Início" required>
            {(p) => <input {...p} name="starts_on" type="date" required defaultValue={today} className={inputClass} />}
          </Field>
          <Field label="Último dia" hint="Em branco: sem data para terminar.">
            {(p) => <input {...p} name="ends_on" type="date" className={inputClass} />}
          </Field>
          <FormFooter error={f.error} pending={f.pending} label="Criar contrato" />
        </form>
      </Modal>
    </>
  );
}

export function ContractActions({ contract }: { contract: Contract }) {
  const end = useModalForm((fd) => setContractEnd(contract.id, fd), "Contrato atualizado");
  const remove = useModalForm(() => deleteContract(contract.id), "Contrato excluído");
  return (
    <div className="flex gap-4">
      <button type="button" onClick={end.show} className="py-2 text-xs text-ocean-200 underline">
        {contract.ends_on ? "Alterar término" : "Encerrar"}{" "}<span className="sr-only">contrato {contract.description}</span>
      </button>
      <button type="button" onClick={remove.show} className="py-2 text-xs text-ocean-400 underline">
        Excluir{" "}<span className="sr-only">contrato {contract.description}</span>
      </button>

      <Modal open={end.open} onClose={end.close} title="Término do contrato">
        <form onSubmit={end.handleSubmit} className="flex flex-col gap-4">
          <Field label="Último dia" hint="O mês é cobrado proporcional até este dia. Em branco: volta a não ter término.">
            {(p) => (
              <input {...p} name="ends_on" type="date" min={contract.starts_on} defaultValue={contract.ends_on ?? ""} className={inputClass} />
            )}
          </Field>
          <FormFooter error={end.error} pending={end.pending} label="Salvar término" />
        </form>
      </Modal>

      <Modal open={remove.open} onClose={remove.close} title="Excluir contrato?">
        <form onSubmit={remove.handleSubmit} className="flex flex-col gap-4">
          <p className="text-sm text-ocean-300">
            Use só para um contrato cadastrado por engano: a receita dele sai de todos os meses. Se o cliente saiu, use “Encerrar”.
          </p>
          <FormFooter error={remove.error} pending={remove.pending} label="Excluir contrato" />
          <button type="button" onClick={remove.close} disabled={remove.pending} className={secondaryButton}>Cancelar</button>
        </form>
      </Modal>
    </div>
  );
}
