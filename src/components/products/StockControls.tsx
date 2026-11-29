"use client";
import { useState } from "react";
import { addStockEntry, adjustLot, stopStockTracking, updateLotLabel } from "@/app/(app)/produtos/[id]/actions";
import { DecimalField, Field, FormFooter, MoneyField } from "@/components/pro/FormParts";
import { inputClass, primaryButton, secondaryButton, selectOptionStyle } from "@/components/pro/styles";
import { useModalForm } from "@/components/pro/useModalForm";
import { Modal } from "@/components/ui/Modal";
import type { StockLot } from "@/lib/erp";

const MASS = ["g", "kg"];
const VOLUME = ["ml", "L"];

export function StockEntryButton({ productId, unit }: { productId: string; unit: string }) {
  // One key per opening: a repeated submit of the same form creates one lot
  const [key, setKey] = useState("");
  const f = useModalForm((fd) => addStockEntry(productId, fd), "Entrada registrada");
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setKey(crypto.randomUUID());
          f.show();
        }}
        className={`${primaryButton} py-2 text-xs`}
      >
        + Entrada
      </button>
      <Modal open={f.open} onClose={f.close} title="Entrada de estoque">
        <form onSubmit={f.handleSubmit} className="flex flex-col gap-4">
          <input type="hidden" name="idempotency_key" value={key} />
          <div className="grid grid-cols-2 gap-3">
            <DecimalField label="Quantidade" name="quantity" required />
            <Field label="Unidade" required>
              {(p) => (
                <select {...p} name="unit" defaultValue={unit} className={inputClass}>
                  {(MASS.includes(unit) ? MASS : VOLUME).map((u) => (
                    <option key={u} value={u} style={selectOptionStyle}>{u}</option>
                  ))}
                </select>
              )}
            </Field>
          </div>
          <MoneyField
            label="Valor pago (total)"
            name="total_cost"
            hint="Vira o custo deste lote. Em branco: usa o preço cadastrado no produto."
          />
          <Field label="Lote" hint="Como está no rótulo.">
            {(p) => (
              <input {...p} name="lot_code" maxLength={60} autoComplete="off" autoCapitalize="characters" spellCheck={false} className={inputClass} />
            )}
          </Field>
          <Field label="Validade">{(p) => <input {...p} name="expires_at" type="date" className={inputClass} />}</Field>
          <FormFooter error={f.error} pending={f.pending} label="Registrar entrada" />
        </form>
      </Modal>
    </>
  );
}

/** Count / write-off and label fix of one lot */
export function LotActions({ lot, expired, canAdjust }: { lot: StockLot; expired: boolean; canAdjust: boolean }) {
  const name = lot.lot_code ? `lote ${lot.lot_code}` : "lote sem código";
  const adjust = useModalForm((fd) => adjustLot(lot.id, fd), "Estoque ajustado");
  const label = useModalForm((fd) => updateLotLabel(lot.id, fd), "Lote atualizado");
  const discard = expired && lot.quantity > 0;
  return (
    <div className="flex gap-4">
      {canAdjust && (
        <button type="button" onClick={adjust.show} className="py-2 text-xs text-ocean-200 underline">
          {discard ? "Descartar" : "Contar"}{" "}<span className="sr-only">{name}</span>
        </button>
      )}
      <button type="button" onClick={label.show} className="py-2 text-xs text-ocean-200 underline">
        Corrigir dados{" "}<span className="sr-only">do {name}</span>
      </button>

      <Modal open={adjust.open} onClose={adjust.close} title={discard ? "Descartar lote vencido" : "Contagem do lote"}>
        <form onSubmit={adjust.handleSubmit} className="flex flex-col gap-4">
          {discard && (
            <p className="text-xs text-status-warning">
              <span aria-hidden>⚠ </span>Descarte o produto conforme o rótulo e a FDS. Nunca jogue no ralo, no lixo comum ou na piscina, nem misture produtos.
            </p>
          )}
          <DecimalField
            label={`Quanto sobrou (${lot.unit})`}
            name="counted"
            required
            defaultValue={discard ? 0 : lot.quantity}
            hint="A diferença vira uma movimentação de ajuste."
          />
          <Field label="Motivo" required>
            {(p) => (
              <input {...p} name="reason" required maxLength={200} defaultValue={discard ? "Vencido" : "Contagem"} className={inputClass} />
            )}
          </Field>
          <FormFooter error={adjust.error} pending={adjust.pending} label="Salvar ajuste" />
        </form>
      </Modal>

      <Modal open={label.open} onClose={label.close} title="Dados do lote">
        <form onSubmit={label.handleSubmit} className="flex flex-col gap-4">
          <Field label="Lote">
            {(p) => (
              <input {...p} name="lot_code" maxLength={60} autoComplete="off" spellCheck={false} defaultValue={lot.lot_code ?? ""} className={inputClass} />
            )}
          </Field>
          <Field label="Validade">
            {(p) => <input {...p} name="expires_at" type="date" defaultValue={lot.expires_at ?? ""} className={inputClass} />}
          </Field>
          <FormFooter error={label.error} pending={label.pending} label="Salvar dados" />
        </form>
      </Modal>
    </div>
  );
}

export function StopTrackingButton({ productId }: { productId: string }) {
  const f = useModalForm(() => stopStockTracking(productId), "Controle de estoque desativado");
  return (
    <>
      <button type="button" onClick={f.show} className="py-2 text-xs text-ocean-400 underline self-center">
        Parar de controlar o estoque
      </button>
      <Modal open={f.open} onClose={f.close} title="Parar de controlar o estoque?">
        <form onSubmit={f.handleSubmit} className="flex flex-col gap-4">
          <p className="text-sm text-ocean-300">
            Os lotes são zerados e as aplicações deixam de debitar este produto. O histórico continua. Para voltar a controlar, registre uma entrada.
          </p>
          <FormFooter error={f.error} pending={f.pending} label="Parar de controlar" />
          <button type="button" onClick={f.close} disabled={f.pending} className={secondaryButton}>Cancelar</button>
        </form>
      </Modal>
    </>
  );
}
