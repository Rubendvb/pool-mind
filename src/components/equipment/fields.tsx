// Shared form bits for the equipment forms (same look as the other app forms)

export const inputCls =
  "glass px-3 py-2.5 text-white placeholder-ocean-400/50 outline-none focus:ring-1 focus:ring-ocean-500 rounded-xl text-sm w-full";
export const selectCls =
  "glass px-3 py-2.5 text-white outline-none focus:ring-1 focus:ring-ocean-500 rounded-xl text-sm bg-transparent w-full";
export const optionCls = "bg-ocean-900";
export const submitCls =
  "bg-ocean-700 hover:bg-ocean-600 disabled:opacity-50 text-white font-semibold py-3 rounded-xl transition-colors mt-1";

export function Field({
  label,
  htmlFor,
  hint,
  children,
}: {
  label: string;
  htmlFor: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={htmlFor} className="text-xs text-ocean-400 font-medium">
        {label}
      </label>
      {children}
      {hint && <p className="text-[11px] text-ocean-400/70 leading-snug">{hint}</p>}
    </div>
  );
}

export function FormError({ error }: { error: string | null }) {
  if (!error) return null;
  return (
    <p role="alert" className="text-sm text-status-danger bg-status-danger/10 px-3 py-2 rounded-lg">
      {error}
    </p>
  );
}

/**
 * datetime-local values have no timezone; the server expects ISO with offset.
 * Converts the named field in place (blank stays blank → server uses now()).
 */
export function localDateTimeToIso(formData: FormData, name: string) {
  const v = formData.get(name);
  if (typeof v === "string" && v.trim() !== "") {
    const d = new Date(v);
    if (!Number.isNaN(d.getTime())) formData.set(name, d.toISOString());
  }
}
