"use client";
import { useId } from "react";
import { CurrencyInput } from "@/components/ui/CurrencyInput";
import { inputClass, labelClass, primaryButton } from "./styles";

/** Label + control + hint, wired by id. `children` receives the ids */
export function Field({
  label,
  hint,
  required,
  children,
}: {
  label: string;
  hint?: string;
  required?: boolean;
  children: (p: { id: string; "aria-describedby"?: string }) => React.ReactNode;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className={labelClass}>
        {label} {required && <span aria-hidden>*</span>}
      </label>
      {children({ id, "aria-describedby": hint ? `${id}-hint` : undefined })}
      {hint && <span id={`${id}-hint`} className="text-[11px] text-ocean-400">{hint}</span>}
    </div>
  );
}

/**
 * Money field. CurrencyInput has no id prop, so a wrapping <label> names it.
 * It sends an empty value for zero: use DecimalField where 0 differs from blank.
 */
export function MoneyField({ label, name, defaultValue, hint }: { label: string; name: string; defaultValue?: number | null; hint?: string }) {
  return (
    <label className="flex flex-col gap-1">
      <span className={labelClass}>{label}</span>
      <CurrencyInput name={name} defaultValue={defaultValue} className={inputClass} />
      {hint && <span className="text-[11px] text-ocean-400">{hint}</span>}
    </label>
  );
}

/** Decimal typed freely ("12,5"). Blank = not informed, "0" = zero */
export function DecimalField({
  label,
  name,
  defaultValue,
  hint,
  required,
}: {
  label: string;
  name: string;
  defaultValue?: number | null;
  hint?: string;
  required?: boolean;
}) {
  return (
    <Field label={label} hint={hint} required={required}>
      {(p) => (
        <input
          {...p}
          name={name}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          pattern="[0-9]+([.,][0-9]+)?"
          title="Número sem separador de milhar, por exemplo 1250,50"
          required={required}
          defaultValue={defaultValue === null || defaultValue === undefined ? "" : String(defaultValue).replace(".", ",")}
          className={inputClass}
        />
      )}
    </Field>
  );
}

export function FormFooter({ error, pending, label }: { error: string | null; pending: boolean; label: string }) {
  return (
    <>
      {error && <p role="alert" className="text-sm text-status-danger"><span aria-hidden>⚠ </span>{error}</p>}
      <button type="submit" disabled={pending} aria-busy={pending} className={primaryButton}>
        {pending ? "Salvando…" : label}
      </button>
    </>
  );
}
