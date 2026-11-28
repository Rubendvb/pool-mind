"use client";
import { useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { createEquipment, updateEquipment } from "@/app/(app)/piscinas/[id]/equipamentos/actions";
import {
  EQUIPMENT_KIND_LABEL,
  EQUIPMENT_KINDS,
  FILTER_MEDIA,
  FILTER_MEDIA_LABEL,
  TREATMENT_KIND_LABEL,
  TREATMENT_KINDS,
  type EquipmentKind,
} from "@/lib/equipment/catalog";
import type { PoolEquipment } from "@/types";
import { Field, FormError, inputCls, optionCls, selectCls, submitCls } from "./fields";

interface Props {
  poolId: string;
  /** Edit mode when present */
  equipment?: PoolEquipment;
  label?: string;
  className?: string;
}

/** Create/edit equipment. Fields depend on the kind; the kind is fixed after creation. */
export function EquipmentFormButton({ poolId, equipment, label, className }: Props) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<EquipmentKind>(equipment?.kind ?? "pump");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { toast } = useToast();
  const editing = !!equipment;
  const f = (name: string) => `eq-${equipment?.id ?? "new"}-${name}`;

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending) return;
    setPending(true);
    setError(null);
    const fd = new FormData(e.currentTarget);
    fd.set("kind", kind);
    const result = editing ? await updateEquipment(equipment.id, fd) : await createEquipment(poolId, fd);
    setPending(false);
    if (result?.error) {
      setError(result.error);
      return;
    }
    setOpen(false);
    toast(editing ? "Equipamento atualizado!" : "Equipamento cadastrado!");
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setError(null);
          setKind(equipment?.kind ?? "pump");
          setOpen(true);
        }}
        className={
          className ??
          "glass px-4 py-2 text-sm font-semibold text-ocean-300 hover:text-white transition-colors rounded-xl"
        }
      >
        {label ?? (editing ? "Editar" : "+ Novo")}
      </button>

      <Modal open={open} onClose={() => { if (!pending) setOpen(false); }} title={editing ? "Editar equipamento" : "Novo equipamento"}>
        <form onSubmit={handleSubmit} className="flex flex-col gap-3">
          <Field label="Tipo" htmlFor={f("kind")}>
            <select
              id={f("kind")}
              value={kind}
              onChange={(e) => setKind(e.target.value as EquipmentKind)}
              disabled={editing}
              className={selectCls}
            >
              {EQUIPMENT_KINDS.map((k) => (
                <option key={k} value={k} className={optionCls}>
                  {EQUIPMENT_KIND_LABEL[k].icon} {EQUIPMENT_KIND_LABEL[k].label}
                </option>
              ))}
            </select>
          </Field>

          <Field label="Nome" htmlFor={f("name")}>
            <input
              id={f("name")}
              name="name"
              required
              maxLength={80}
              defaultValue={equipment?.name ?? ""}
              placeholder={kind === "pump" ? "Ex: Bomba 1/2 cv" : kind === "filter" ? "Ex: Filtro de areia" : "Ex: Válvula do filtro"}
              className={inputCls}
            />
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Marca" htmlFor={f("brand")}>
              <input id={f("brand")} name="brand" maxLength={80} defaultValue={equipment?.brand ?? ""} className={inputCls} />
            </Field>
            <Field label="Modelo" htmlFor={f("model")}>
              <input id={f("model")} name="model" maxLength={80} defaultValue={equipment?.model ?? ""} className={inputCls} />
            </Field>
          </div>

          {kind === "pump" && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Vazão nominal (m³/h)" htmlFor={f("flow")}>
                  <input
                    id={f("flow")}
                    name="nominal_flow_m3h"
                    type="number"
                    inputMode="decimal"
                    step="0.1"
                    min="0"
                    defaultValue={equipment?.nominal_flow_m3h ?? ""}
                    className={inputCls}
                  />
                </Field>
                <Field label="Potência (cv)" htmlFor={f("power")}>
                  <input
                    id={f("power")}
                    name="power_cv"
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min="0"
                    defaultValue={equipment?.power_cv ?? ""}
                    className={inputCls}
                  />
                </Field>
              </div>
              <p className="text-[11px] text-ocean-400/70 leading-snug -mt-1">
                A vazão nominal está na etiqueta ou no manual (curva da bomba). Ela é medida sem perda de carga: a vazão real é menor.
              </p>
              <Field
                label="Horas já acumuladas (opcional)"
                htmlFor={f("offset")}
                hint="Horas de uso antes de começar a registrar aqui (horímetro ou estimativa)."
              >
                <input
                  id={f("offset")}
                  name="hour_meter_offset"
                  type="number"
                  inputMode="decimal"
                  step="0.1"
                  min="0"
                  defaultValue={equipment?.hour_meter_offset ? equipment.hour_meter_offset : ""}
                  className={inputCls}
                />
              </Field>
            </>
          )}

          {kind === "filter" && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Elemento filtrante" htmlFor={f("media")}>
                  <select id={f("media")} name="filter_media" defaultValue={equipment?.filter_media ?? "areia"} className={selectCls}>
                    {FILTER_MEDIA.map((m) => (
                      <option key={m} value={m} className={optionCls}>
                        {FILTER_MEDIA_LABEL[m]}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Vazão máxima (m³/h)" htmlFor={f("maxflow")}>
                  <input
                    id={f("maxflow")}
                    name="filter_max_flow_m3h"
                    type="number"
                    inputMode="decimal"
                    step="0.1"
                    min="0"
                    defaultValue={equipment?.filter_max_flow_m3h ?? ""}
                    className={inputCls}
                  />
                </Field>
              </div>
              <div className="grid grid-cols-[1fr_auto] gap-3 items-end">
                <Field label="Pressão de filtro limpo" htmlFor={f("clean")}>
                  <input
                    id={f("clean")}
                    name="clean_pressure"
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min="0"
                    defaultValue={equipment?.clean_pressure_kgf ?? ""}
                    className={inputCls}
                  />
                </Field>
                <select name="pressure_unit" defaultValue="kgf" aria-label="Unidade da pressão" className={`${selectCls} w-auto`}>
                  <option value="kgf" className={optionCls}>kgf/cm²</option>
                  <option value="bar" className={optionCls}>bar</option>
                  <option value="psi" className={optionCls}>psi</option>
                </select>
              </div>
              <p className="text-[11px] text-ocean-400/70 leading-snug -mt-1">
                Leia o manômetro logo após uma retrolavagem (ou com o cartucho limpo), com a bomba em Filtrar. É a referência para o alerta de limpeza.
              </p>
            </>
          )}

          {kind === "treatment" && (
            <Field label="Sistema" htmlFor={f("treatment")}>
              <select id={f("treatment")} name="treatment_kind" defaultValue={equipment?.treatment_kind ?? "clorador_pastilha"} className={selectCls}>
                {TREATMENT_KINDS.map((t) => (
                  <option key={t} value={t} className={optionCls}>
                    {TREATMENT_KIND_LABEL[t]}
                  </option>
                ))}
              </select>
            </Field>
          )}

          <Field label="Data de instalação (opcional)" htmlFor={f("installed")}>
            <input id={f("installed")} name="installed_at" type="date" defaultValue={equipment?.installed_at ?? ""} className={inputCls} />
          </Field>

          <Field label="Observações" htmlFor={f("notes")}>
            <textarea id={f("notes")} name="notes" rows={2} maxLength={500} defaultValue={equipment?.notes ?? ""} className={inputCls} />
          </Field>

          <FormError error={error} />
          <button type="submit" disabled={pending} aria-busy={pending} className={submitCls}>
            {pending ? "Salvando..." : editing ? "Salvar" : "Cadastrar"}
          </button>
        </form>
      </Modal>
    </>
  );
}
