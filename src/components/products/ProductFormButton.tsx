"use client";
import { useId, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { CurrencyInput } from "@/components/ui/CurrencyInput";
import { useToast } from "@/components/ui/Toast";
import { addProduct, updateProduct } from "@/app/(app)/produtos/actions";
import { DosageRulesSection } from "./DosageRulesSection";
import { catalogForCategory, getCatalogItem } from "@/lib/chemistry/catalog";
import type { Product, ProductCategory, ProductUnit, DosageEffectType } from "@/types";

const CATEGORIES: { value: ProductCategory; label: string }[] = [
  { value: "chlorine", label: "Cloro" },
  { value: "ph_up", label: "pH+" },
  { value: "ph_down", label: "pH-" },
  { value: "alkalinity_up", label: "Alcalinidade" },
  { value: "algaecide", label: "Algicida" },
  { value: "clarifier", label: "Clarificante" },
  { value: "stabilizer", label: "Estabilizante" },
  { value: "hardness_up", label: "Dureza" },
  { value: "other", label: "Outro" },
];

const UNITS: ProductUnit[] = ["g", "kg", "ml", "L"];

const EFFECT_TYPES: { value: DosageEffectType; label: string }[] = [
  { value: "chlorine_ppm", label: "Cloro (mg/L)" },
  { value: "ph_delta", label: "Delta de pH" },
  { value: "alkalinity_ppm", label: "Alcalinidade (ppm)" },
  { value: "hardness_ppm", label: "Dureza (mg/L)" },
];

const DEFAULT_EFFECT_TYPE: Partial<Record<ProductCategory, DosageEffectType>> = {
  chlorine: "chlorine_ppm",
  ph_up: "ph_delta",
  ph_down: "ph_delta",
  alkalinity_up: "alkalinity_ppm",
  hardness_up: "hardness_ppm",
};

const selectClass =
  "glass px-3 py-2.5 text-white outline-none focus:ring-1 focus:ring-ocean-500 rounded-xl text-sm bg-transparent appearance-none";
const inputClass =
  "glass px-3 py-2.5 text-white placeholder-ocean-400/50 outline-none focus:ring-1 focus:ring-ocean-500 rounded-xl text-sm";
const labelClass = "text-xs text-ocean-400 font-medium";

interface Props {
  product?: Product;
  /** New product in this company's stock (default: the user's own) */
  orgId?: string;
}

export function ProductFormButton({ product, orgId }: Props) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { toast } = useToast();
  const [showDosage, setShowDosage] = useState(
    !!(product?.dosage_reference_amount || product?.dosage_effect_value)
  );
  const [showPrice, setShowPrice] = useState(!!(product?.price || product?.package_quantity));
  const [showRules, setShowRules] = useState(false);
  const [category, setCategory] = useState<ProductCategory>(product?.category ?? "other");
  const [catalogKey, setCatalogKey] = useState(product?.catalog_key ?? "");
  const [concentration, setConcentration] = useState(product?.concentration?.toString() ?? "");
  const [unit, setUnit] = useState<ProductUnit>(product?.unit ?? "g");
  const isEdit = !!product;
  // Tracked stock: the expiry belongs to each lot
  const tracked = isEdit && product.quantity !== null;
  const id = useId();
  const catalogOptions = catalogForCategory(category);
  const linkedItem = getCatalogItem(catalogKey);

  function handleCategoryChange(next: ProductCategory) {
    setCategory(next);
    // A reference product only makes sense for its own category
    if (linkedItem && linkedItem.category !== next) setCatalogKey("");
  }

  function handleCatalogChange(key: string) {
    setCatalogKey(key);
    const item = getCatalogItem(key);
    if (!item) return;
    // The concentration comes only from the label: never pre-filled with the typical value
    // Keep the user's stock unit when the dimension matches (kg ↔ g, L ↔ ml)
    const isLiquid = item.unit === "ml";
    const unitIsLiquid = unit === "ml" || unit === "L";
    if (isLiquid !== unitIsLiquid) setUnit(item.unit);
  }

  function handleOpen() {
    setError(null);
    setOpen(true);
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPending(true);
    setError(null);
    const formData = new FormData(e.currentTarget);
    const result = isEdit
      ? await updateProduct(product.id, formData)
      : await addProduct(formData, orgId ?? null);
    if (result?.error) {
      setError(result.error);
      setPending(false);
    } else {
      setOpen(false);
      setPending(false);
      toast(isEdit ? "Produto atualizado!" : "Produto adicionado!");
    }
  }

  return (
    <>
      {isEdit ? (
        <button
          onClick={handleOpen}
          title="Editar produto"
          className="p-1.5 rounded-lg text-ocean-400/50 hover:text-ocean-300 hover:bg-white/10 transition-all"
        >
          <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
            <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
          </svg>
        </button>
      ) : (
        <button
          onClick={handleOpen}
          className="glass px-4 py-2 text-sm font-semibold text-ocean-300 hover:text-white transition-colors rounded-xl"
        >
          + Produto
        </button>
      )}

      <Modal
        open={open}
        onClose={() => { if (!pending) setOpen(false); }}
        title={isEdit ? "Editar produto" : "Novo produto"}
      >
        <form onSubmit={handleSubmit} className="flex flex-col gap-3">
          {/* Nome */}
          <div className="flex flex-col gap-1">
            <label htmlFor={`${id}-name`} className={labelClass}>Nome *</label>
            <input
              id={`${id}-name`}
              name="name"
              type="text"
              required
              defaultValue={product?.name}
              placeholder="Ex: Cloro granulado 90%"
              className={inputClass}
            />
          </div>

          {/* Categoria + Unidade */}
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label htmlFor={`${id}-category`} className={labelClass}>Categoria *</label>
              <select
                id={`${id}-category`}
                name="category"
                required
                value={category}
                onChange={(e) => handleCategoryChange(e.target.value as ProductCategory)}
                className={selectClass}
              >
                {CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value} style={{ background: "#03045e" }}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor={`${id}-unit`} className={labelClass}>Unidade *</label>
              <select
                id={`${id}-unit`}
                name="unit"
                required
                value={unit}
                onChange={(e) => setUnit(e.target.value as ProductUnit)}
                className={selectClass}
              >
                {UNITS.map((u) => (
                  <option key={u} value={u} style={{ background: "#03045e" }}>
                    {u}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Produto de referência (Fase 8) */}
          {catalogOptions.length > 0 && (
            <div className="flex flex-col gap-1">
              <label htmlFor={`${id}-catalog`} className={labelClass}>Produto de referência (fórmula exata)</label>
              <select
                id={`${id}-catalog`}
                name="catalog_key"
                value={catalogKey}
                onChange={(e) => handleCatalogChange(e.target.value)}
                className={selectClass}
              >
                <option value="" style={{ background: "#03045e" }}>— Nenhum —</option>
                {catalogOptions.map((item) => (
                  <option key={item.key} value={item.key} style={{ background: "#03045e" }}>
                    {item.name} ({item.activeCompound})
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-ocean-400/60 leading-snug">
                {linkedItem
                  ? `Concentração = ${linkedItem.concentrationLabel}. Copie da embalagem: sem ela, a dose não é calculada.`
                  : "Vincule ao composto do rótulo para o app calcular a dose exata (inclusive de pH)."}
              </p>
            </div>
          )}

          {/* Concentração + Quantidade */}
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label htmlFor={`${id}-concentration`} className={labelClass}>Concentração (%)</label>
              <input
                id={`${id}-concentration`}
                name="concentration"
                type="number"
                min="0"
                max="100"
                step="0.01"
                value={concentration}
                onChange={(e) => setConcentration(e.target.value)}
                placeholder="Ex: 90"
                className={inputClass}
              />
            </div>
            {isEdit ? (
              <div className="flex flex-col gap-1">
                <label htmlFor={`${id}-min`} className={labelClass}>Estoque mínimo ({unit})</label>
                <input
                  id={`${id}-min`}
                  name="min_quantity"
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  defaultValue={product.min_quantity ?? ""}
                  placeholder="Padrão"
                  aria-describedby={`${id}-min-hint`}
                  className={inputClass}
                />
              </div>
            ) : (
              <div className="flex flex-col gap-1">
                <label htmlFor={`${id}-quantity`} className={labelClass}>Quantidade disponível ({unit})</label>
                <input
                  id={`${id}-quantity`}
                  name="quantity"
                  type="number"
                  min="0"
                  step="0.001"
                  placeholder="Ex: 1000"
                  className={inputClass}
                />
              </div>
            )}
          </div>
          {isEdit && (
            <p id={`${id}-min-hint`} className="text-[11px] text-ocean-400 leading-snug">
              Sem mínimo definido, o aviso aparece com 1 kg/L ou 500 g/ml. A quantidade muda em “Estoque” (entrada, contagem ou descarte).
            </p>
          )}

          {/* Fabricante */}
          <div className="flex flex-col gap-1">
            <label htmlFor={`${id}-manufacturer`} className={labelClass}>Fabricante</label>
            <input
              id={`${id}-manufacturer`}
              name="manufacturer"
              type="text"
              defaultValue={product?.manufacturer ?? ""}
              placeholder="Ex: Astral Pool"
              className={inputClass}
            />
          </div>

          {/* Validade (em produto com estoque, cada lote tem a sua) */}
          {!tracked && <div className="flex flex-col gap-1">
            <label htmlFor={`${id}-expiration`} className={labelClass}>Validade</label>
            <input
              id={`${id}-expiration`}
              name="expiration_date"
              type="date"
              defaultValue={product?.expiration_date ?? ""}
              className={inputClass}
            />
          </div>}

          {/* Observações */}
          <div className="flex flex-col gap-1">
            <label htmlFor={`${id}-notes`} className={labelClass}>Observações</label>
            <input
              id={`${id}-notes`}
              name="notes"
              type="text"
              defaultValue={product?.notes ?? ""}
              placeholder="Ex: Guardar em local fresco e seco"
              className={inputClass}
            />
          </div>

          {/* Dosagem personalizada */}
          <div className="flex flex-col gap-2 pt-1 border-t border-white/10">
            <button
              type="button"
              onClick={() => setShowDosage((v) => !v)}
              className="flex items-center justify-between text-xs font-semibold text-ocean-300 hover:text-white transition-colors"
            >
              <span>Dosagem personalizada</span>
              <span className="text-ocean-400">{showDosage ? "▲ ocultar" : "▼ configurar"}</span>
            </button>

            {showDosage && (
              <div className="flex flex-col gap-3">
                <p className="text-xs text-ocean-400/70 leading-relaxed">
                  Ex: 10 g deste produto em 10.000 L eleva o cloro em 0,5 mg/L → preencha: ref. 10, vol. 10.000, efeito 0,5.
                  A quantidade de referência é na unidade do produto ({unit}){unit === "kg" ? ": 10 g = 0,01 kg" : unit === "L" ? ": 10 ml = 0,01 L" : ""}.
                </p>
                <div className="grid grid-cols-2 gap-3">
                  <div className="flex flex-col gap-1">
                    <label htmlFor={`${id}-ref-amount`} className={labelClass}>Qtd. referência ({unit})</label>
                    <input
                      id={`${id}-ref-amount`}
                      name="dosage_reference_amount"
                      type="number"
                      min="0"
                      step="0.001"
                      defaultValue={product?.dosage_reference_amount ?? ""}
                      placeholder="Ex: 10"
                      className={inputClass}
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label htmlFor={`${id}-ref-liters`} className={labelClass}>Volume ref. (L)</label>
                    <input
                      id={`${id}-ref-liters`}
                      name="dosage_reference_liters"
                      type="number"
                      min="0"
                      step="1"
                      defaultValue={product?.dosage_reference_liters ?? ""}
                      placeholder="Ex: 10000"
                      className={inputClass}
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="flex flex-col gap-1">
                    <label htmlFor={`${id}-effect-value`} className={labelClass}>Efeito por ref.</label>
                    <input
                      id={`${id}-effect-value`}
                      name="dosage_effect_value"
                      type="number"
                      min="0"
                      step="0.0001"
                      defaultValue={product?.dosage_effect_value ?? ""}
                      placeholder="Ex: 0.5"
                      className={inputClass}
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label htmlFor={`${id}-effect-type`} className={labelClass}>Tipo de efeito</label>
                    <select
                      id={`${id}-effect-type`}
                      name="dosage_effect_type"
                      defaultValue={product?.dosage_effect_type ?? DEFAULT_EFFECT_TYPE[category] ?? ""}
                      className={selectClass}
                    >
                      <option value="" style={{ background: "#03045e" }}>—</option>
                      {EFFECT_TYPES.map((e) => (
                        <option key={e.value} value={e.value} style={{ background: "#03045e" }}>
                          {e.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Preço e embalagem */}
          <div className="flex flex-col gap-2 pt-1 border-t border-white/10">
            <button
              type="button"
              onClick={() => setShowPrice((v) => !v)}
              className="flex items-center justify-between text-xs font-semibold text-ocean-300 hover:text-white transition-colors"
            >
              <span>Preço e embalagem</span>
              <span className="text-ocean-400">{showPrice ? "▲ ocultar" : "▼ configurar"}</span>
            </button>

            {showPrice && (
              <div className="flex flex-col gap-3">
                <p className="text-xs text-ocean-400/70 leading-relaxed">
                  Ex: saco de 10 kg por R$ 89,90 → preencha: preço 89,90, qtd. 10, unidade kg.
                </p>
                <div className="grid grid-cols-2 gap-4">
                  <div className="flex flex-col gap-1">
                    <label htmlFor={`${id}-price`} className={labelClass}>Preço (R$)</label>
                    <CurrencyInput
                      id={`${id}-price`}
                      name="price"
                      defaultValue={product?.price}
                      placeholder="89,90"
                      className={inputClass}
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label htmlFor={`${id}-package`} className={labelClass}>Qtd. embalagem</label>
                    <input
                      id={`${id}-package`}
                      name="package_quantity"
                      type="number"
                      min="0"
                      step="0.001"
                      defaultValue={product?.package_quantity ?? ""}
                      placeholder="Ex: 10"
                      className={inputClass}
                    />
                  </div>
                </div>
                <div className="flex flex-col gap-1">
                  <label htmlFor={`${id}-price-unit`} className={labelClass}>Unidade da embalagem</label>
                  <select
                    id={`${id}-price-unit`}
                    name="price_unit"
                    defaultValue={product?.price_unit ?? ""}
                    className={selectClass}
                  >
                    <option value="" style={{ background: "#03045e" }}>—</option>
                    {UNITS.map((u) => (
                      <option key={u} value={u} style={{ background: "#03045e" }}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}
          </div>

          {/* Regras de dosagem */}
          <div className="flex flex-col gap-2 pt-1 border-t border-white/10">
            <button
              type="button"
              onClick={() => setShowRules((v) => !v)}
              className="flex items-center justify-between text-xs font-semibold text-ocean-300 hover:text-white transition-colors"
            >
              <span>Regras de dosagem</span>
              <span className="text-ocean-400">{showRules ? "▲ ocultar" : "▼ configurar"}</span>
            </button>

            {showRules && (
              isEdit ? (
                <DosageRulesSection productId={product.id} />
              ) : (
                <p className="text-xs text-ocean-400/60">
                  Salve o produto primeiro para configurar regras de dosagem.
                </p>
              )
            )}
          </div>

          {error && (
            <p role="alert" className="text-sm text-status-danger bg-status-danger/10 px-3 py-2 rounded-lg">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={pending}
            aria-busy={pending}
            className="bg-ocean-700 hover:bg-ocean-600 disabled:opacity-50 text-white font-semibold py-3 rounded-xl transition-colors mt-1"
          >
            {pending ? "Salvando..." : isEdit ? "Salvar alterações" : "Adicionar produto"}
          </button>
        </form>
      </Modal>
    </>
  );
}
