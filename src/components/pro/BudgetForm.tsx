"use client";
import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { saveBudget } from "@/app/(app)/pro/orcamentos/actions";
import { useToast } from "@/components/ui/Toast";
import { budgetSubtotal, lineTotal, MAX_BUDGET_ITEMS } from "@/lib/erp";
import { formatCurrency } from "@/lib/finance";
import { Field, FormFooter } from "./FormParts";
import { inputClass, labelClass, secondaryButton, selectOptionStyle } from "./styles";

type Kind = "service" | "product";

interface Line {
  key: number;
  kind: Kind;
  description: string;
  quantity: string;
  price: string;
}

export interface BudgetDraft {
  id: string;
  clientId: string;
  title: string;
  validUntil: string | null;
  notes: string | null;
  discount: number;
  items: { kind: Kind; description: string; quantity: number; unit_price: number }[];
}

// Typed freely with comma or dot ("12,5"); the server validates again
const toNumber = (v: string) => Number(v.trim().replace(",", "."));
const toText = (n: number) => String(n).replace(".", ",");
const DECIMAL = "[0-9]+([.,][0-9]+)?";
const DECIMAL_HELP = "Número sem separador de milhar, por exemplo 1250,50";

const emptyLine = (key: number): Line => ({ key, kind: "service", description: "", quantity: "1", price: "" });

/** New budget, or edit of a draft (the client is fixed after creation) */
export function BudgetForm({
  clients,
  defaultClientId,
  draft,
}: {
  clients: { id: string; name: string }[];
  defaultClientId?: string;
  draft?: BudgetDraft;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const uid = useId();
  const nextKey = useRef(draft?.items.length ?? 1);
  const addButton = useRef<HTMLButtonElement>(null);
  const focusKey = useRef<number | null>(null);
  const [lines, setLines] = useState<Line[]>(
    draft
      ? draft.items.map((i, key) => ({
          key,
          kind: i.kind,
          description: i.description,
          quantity: toText(i.quantity),
          price: toText(i.unit_price),
        }))
      : [emptyLine(0)]
  );
  const [discount, setDiscount] = useState(draft && draft.discount > 0 ? toText(draft.discount) : "");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A new line gets the focus, so keyboard and screen-reader users land on it
  useEffect(() => {
    if (focusKey.current === null) return;
    document.getElementById(`${uid}-desc-${focusKey.current}`)?.focus();
    focusKey.current = null;
  }, [lines, uid]);

  const update = (key: number, patch: Partial<Line>) =>
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const priced = lines
    .map((l) => ({ quantity: toNumber(l.quantity), unit_price: toNumber(l.price) }))
    .filter((l) => Number.isFinite(l.quantity) && Number.isFinite(l.unit_price));
  const subtotal = budgetSubtotal(priced);
  const discountValue = Number.isFinite(toNumber(discount)) ? toNumber(discount) : 0;

  function addLine() {
    const key = nextKey.current++;
    focusKey.current = key;
    setLines((ls) => [...ls, emptyLine(key)]);
  }

  function removeLine(key: number) {
    setLines((ls) => ls.filter((l) => l.key !== key));
    addButton.current?.focus();
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending) return;
    const fd = new FormData(e.currentTarget);
    setPending(true);
    setError(null);
    try {
      const result = await saveBudget(draft?.id ?? null, draft?.clientId ?? String(fd.get("client_id") ?? ""), {
        title: fd.get("title"),
        valid_until: fd.get("valid_until"),
        notes: fd.get("notes"),
        discount,
        items: lines.map((l) => ({
          kind: l.kind,
          description: l.description,
          quantity: l.quantity,
          unit_price: l.price,
        })),
      });
      if ("error" in result) {
        setError(result.error);
        setPending(false);
        return;
      }
      toast(draft ? "Orçamento salvo" : "Orçamento criado");
      // Stays disabled until the next page: a second click would create another budget
      if (draft) {
        setPending(false);
        router.refresh();
      } else {
        router.push(`/pro/orcamentos/${result.id}`);
      }
    } catch {
      setError("Sem conexão com o servidor. Tente de novo.");
      setPending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} aria-label={draft ? "Editar orçamento" : "Novo orçamento"} className="flex flex-col gap-4">
      <div className="glass p-4 flex flex-col gap-4">
        {!draft && (
          <Field label="Cliente" required>
            {(p) => (
              <select {...p} name="client_id" required defaultValue={defaultClientId ?? ""} className={inputClass}>
                <option value="" disabled style={selectOptionStyle}>Escolha…</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id} style={selectOptionStyle}>{c.name}</option>
                ))}
              </select>
            )}
          </Field>
        )}
        <Field label="Título" required>
          {(p) => (
            <input {...p} name="title" required maxLength={120} defaultValue={draft?.title} placeholder="Ex.: Troca da areia do filtro" className={inputClass} />
          )}
        </Field>
        <Field label="Válido até" hint="Em branco: sem prazo.">
          {(p) => <input {...p} name="valid_until" type="date" defaultValue={draft?.validUntil ?? ""} className={inputClass} />}
        </Field>
      </div>

      {lines.map((line, i) => {
        const value = lineTotal({ quantity: toNumber(line.quantity), unit_price: toNumber(line.price) });
        const id = (name: string) => `${uid}-${name}-${line.key}`;
        return (
          <fieldset key={line.key} className="glass p-4 flex flex-col gap-3">
            <legend className="sr-only">Item {i + 1}</legend>
            <div className="flex justify-between items-center gap-2">
              <span aria-hidden className="text-xs font-semibold text-ocean-400">Item {i + 1}</span>
              {lines.length > 1 && (
                <button type="button" onClick={() => removeLine(line.key)} className="py-2 text-xs text-status-danger underline">
                  Remover{" "}<span className="sr-only">item {i + 1}</span>
                </button>
              )}
            </div>
            <fieldset className="flex gap-4">
              <legend className={labelClass}>Tipo</legend>
              {(["service", "product"] as const).map((kind) => (
                <div key={kind} className="flex items-center gap-2 py-2">
                  <input
                    id={id(kind)}
                    type="radio"
                    name={id("kind")}
                    checked={line.kind === kind}
                    onChange={() => update(line.key, { kind })}
                    className="size-4 accent-ocean-500"
                  />
                  <label htmlFor={id(kind)} className="text-sm text-white">{kind === "service" ? "Serviço" : "Produto"}</label>
                </div>
              ))}
            </fieldset>
            <div className="flex flex-col gap-1">
              <label htmlFor={id("desc")} className={labelClass}>Descrição <span aria-hidden>*</span></label>
              <input
                id={id("desc")}
                required
                maxLength={200}
                value={line.description}
                onChange={(e) => update(line.key, { description: e.target.value })}
                className={inputClass}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1">
                <label htmlFor={id("qty")} className={labelClass}>Quantidade <span aria-hidden>*</span></label>
                <input
                  id={id("qty")}
                  required
                  inputMode="decimal"
                  autoComplete="off"
                  pattern={DECIMAL}
                  title={DECIMAL_HELP}
                  value={line.quantity}
                  onChange={(e) => update(line.key, { quantity: e.target.value })}
                  className={inputClass}
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor={id("price")} className={labelClass}>Preço unitário (R$) <span aria-hidden>*</span></label>
                <input
                  id={id("price")}
                  required
                  inputMode="decimal"
                  autoComplete="off"
                  pattern={DECIMAL}
                  title={DECIMAL_HELP}
                  value={line.price}
                  onChange={(e) => update(line.key, { price: e.target.value })}
                  className={inputClass}
                />
              </div>
            </div>
            <p className="text-xs text-ocean-300 text-right">{Number.isFinite(value) ? formatCurrency(value) : "—"}</p>
          </fieldset>
        );
      })}

      {/* Kept mounted at the limit: it receives the focus after a removal */}
      <button
        ref={addButton}
        type="button"
        onClick={addLine}
        disabled={lines.length >= MAX_BUDGET_ITEMS}
        className={secondaryButton}
      >
        + Item
      </button>

      <div className="glass p-4 flex flex-col gap-4">
        <Field label="Desconto (R$)">
          {(p) => (
            <input
              {...p}
              inputMode="decimal"
              autoComplete="off"
              pattern={DECIMAL}
              title={DECIMAL_HELP}
              value={discount}
              onChange={(e) => setDiscount(e.target.value)}
              className={inputClass}
            />
          )}
        </Field>
        <Field label="Observações para o cliente" hint="Saem no PDF. Ex.: forma de pagamento, prazo, garantia.">
          {(p) => <textarea {...p} name="notes" rows={3} maxLength={2000} defaultValue={draft?.notes ?? ""} className={inputClass} />}
        </Field>
        <p className="flex justify-between text-sm font-semibold text-white">
          <span>Total</span>
          <span>{formatCurrency(subtotal - discountValue)}</span>
        </p>
        <FormFooter error={error} pending={pending} label={draft ? "Salvar rascunho" : "Criar orçamento"} />
      </div>
    </form>
  );
}
