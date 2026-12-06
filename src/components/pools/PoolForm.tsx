"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createPool, updatePool } from "@/app/(app)/piscinas/actions";
import { calcPoolGeometry } from "@/lib/calculators/volume";
import { useToast } from "@/components/ui/Toast";
import type { Pool, PoolShape, PoolType } from "@/types";

const SHAPES: { value: PoolShape; label: string; icon: string }[] = [
  { value: "rectangular", label: "Retangular", icon: "▭" },
  { value: "square", label: "Quadrada", icon: "□" },
  { value: "round", label: "Redonda", icon: "◯" },
  { value: "oval", label: "Oval", icon: "⬭" },
  { value: "free", label: "Livre", icon: "✎" },
];

const LININGS: { value: PoolType; label: string }[] = [
  { value: "vinil", label: "Vinil" },
  { value: "fibra", label: "Fibra" },
  { value: "azulejo", label: "Azulejo" },
  { value: "pastilha", label: "Pastilha" },
  { value: "pintura", label: "Pintura" },
  { value: "alvenaria", label: "Alvenaria (outro acabamento)" },
  { value: "outro", label: "Outro" },
];

const inputClass =
  "glass px-3 py-2.5 text-white placeholder-ocean-400/50 outline-none focus:ring-1 focus:ring-ocean-500 rounded-xl text-sm w-full";
const labelClass = "text-xs text-ocean-400 font-medium";

const num = (v: string) => {
  const n = Number(v.replace(",", "."));
  return v.trim() === "" || !Number.isFinite(n) ? null : n;
};
const str = (v: number | null | undefined) => (v === null || v === undefined ? "" : String(v));

function Field({
  label,
  name,
  value,
  onChange,
  unit,
  placeholder,
  step = "0.01",
  min = "0",
}: {
  label: string;
  name: string;
  value: string;
  onChange: (v: string) => void;
  unit: string;
  placeholder?: string;
  step?: string;
  min?: string;
}) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={`pool-${name}`} className={labelClass}>{label}</label>
      <div className="relative">
        <input
          id={`pool-${name}`}
          name={name}
          type="number"
          inputMode="decimal"
          min={min}
          step={step}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className={`${inputClass} pr-9`}
        />
        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-white/35 pointer-events-none">{unit}</span>
      </div>
    </div>
  );
}

interface Props {
  pool?: Pool;
  /** Where to go after saving (create only) */
  redirectTo?: string;
  /** Fase 13 (create only): company that will own the pool and the client's property */
  organizationId?: string;
  propertyId?: string;
}

export function PoolForm({ pool, redirectTo = "/", organizationId, propertyId }: Props) {
  const router = useRouter();
  const { toast } = useToast();
  const isEdit = !!pool;

  const [name, setName] = useState(pool?.name ?? "Piscina Principal");
  const [type, setType] = useState<PoolType>(pool?.type ?? "vinil");
  const [shape, setShape] = useState<PoolShape>(pool?.shape ?? "rectangular");
  const [length, setLength] = useState(str(pool?.length_m));
  const [width, setWidth] = useState(str(pool?.width_m));
  const [diameter, setDiameter] = useState(str(pool?.diameter_m));
  const [depthMin, setDepthMin] = useState(str(pool?.depth_min_m));
  const [depthMax, setDepthMax] = useState(str(pool?.depth_max_m));
  const [adjustment, setAdjustment] = useState(pool?.volume_adjustment_l ? String(pool.volume_adjustment_l) : "");
  const [volume, setVolume] = useState(str(pool?.volume));
  const [installedAt, setInstalledAt] = useState(pool?.installed_at ?? "");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Edit mode: the save button stays disabled until something differs from the last saved state
  const values = JSON.stringify([name, type, shape, length, width, diameter, depthMin, depthMax, adjustment, volume, installedAt]);
  const [savedValues, setSavedValues] = useState(values);
  const dirty = !isEdit || values !== savedValues;

  // Live preview — the server recalculates on save, this is only for feedback
  const geometry = useMemo(
    () =>
      shape === "free"
        ? null
        : calcPoolGeometry({
            shape,
            length: num(length),
            width: num(width),
            diameter: num(diameter),
            depthMin: num(depthMin),
            depthMax: num(depthMax),
            adjustmentLiters: num(adjustment),
          }),
    [shape, length, width, diameter, depthMin, depthMax, adjustment]
  );

  // Required fields: name and, by shape, the volume (free) or enough measures to calculate it
  const freeVolume = num(volume);
  const complete =
    name.trim() !== "" && (shape === "free" ? freeVolume !== null && freeVolume > 0 : geometry !== null);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPending(true);
    setError(null);
    const submitted = values;
    const formData = new FormData(e.currentTarget);
    formData.set("shape", shape);
    const result = isEdit ? await updatePool(pool.id, formData) : await createPool(formData);
    setPending(false);
    if (result && "error" in result && result.error) {
      setError(result.error);
      return;
    }
    if (isEdit) setSavedValues(submitted);
    toast(isEdit ? "Piscina atualizada!" : "Piscina criada!");
    if (!isEdit) router.push(redirectTo);
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      {!isEdit && organizationId && <input type="hidden" name="organization_id" value={organizationId} />}
      {!isEdit && propertyId && <input type="hidden" name="property_id" value={propertyId} />}
      <div className="flex flex-col gap-1">
        <label htmlFor="pool-name" className={labelClass}>Nome *</label>
        <input
          id="pool-name"
          name="name"
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Ex: Piscina da casa"
          className={inputClass}
        />
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor="pool-type" className={labelClass}>Revestimento *</label>
        <select
          id="pool-type"
          name="type"
          value={type}
          onChange={(e) => setType(e.target.value as PoolType)}
          className={`${inputClass} bg-transparent`}
        >
          {LININGS.map((l) => (
            <option key={l.value} value={l.value} style={{ background: "#03045e" }}>{l.label}</option>
          ))}
        </select>
        <p className="text-[11px] text-ocean-400/60">Define a faixa ideal de dureza (vinil e fibra precisam de menos cálcio).</p>
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className={labelClass}>Formato *</legend>
        <div className="grid grid-cols-5 gap-2" role="radiogroup">
          {SHAPES.map((s) => (
            <button
              key={s.value}
              type="button"
              role="radio"
              aria-checked={shape === s.value}
              onClick={() => setShape(s.value)}
              className={`flex flex-col items-center gap-0.5 py-2 rounded-xl text-[11px] transition-colors ${
                shape === s.value ? "bg-ocean-700 text-white" : "glass text-ocean-300 hover:text-white"
              }`}
            >
              <span className="text-lg leading-none" aria-hidden>{s.icon}</span>
              {s.label}
            </button>
          ))}
        </div>
      </fieldset>

      {shape === "free" ? (
        <div className="flex flex-col gap-1">
          <Field label="Volume *" name="volume" value={volume} onChange={setVolume} unit="L" placeholder="Ex: 30000" step="1" min="1" />
          <p className="text-[11px] text-ocean-400/60">
            Use para formatos irregulares. Se souber as medidas, um formato geométrico calcula o volume para você.
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3">
            {(shape === "rectangular" || shape === "square" || shape === "oval") && (
              <Field label={shape === "square" ? "Lado *" : "Comprimento *"} name="length_m" value={length} onChange={setLength} unit="m" placeholder="8" />
            )}
            {(shape === "rectangular" || shape === "oval") && (
              <Field label="Largura *" name="width_m" value={width} onChange={setWidth} unit="m" placeholder="4" />
            )}
            {shape === "round" && (
              <Field label="Diâmetro *" name="diameter_m" value={diameter} onChange={setDiameter} unit="m" placeholder="4" />
            )}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Profundidade mínima" name="depth_min_m" value={depthMin} onChange={setDepthMin} unit="m" placeholder="1.0" />
            <Field label="Profundidade máxima" name="depth_max_m" value={depthMax} onChange={setDepthMax} unit="m" placeholder="1.8" />
          </div>
          <p className="text-[11px] text-ocean-400/60 -mt-1">
            * Ao menos uma profundidade é obrigatória. Fundo nivelado (sem parte rasa)? Preencha só uma e deixe a outra em branco ou 0.
          </p>
          <div className="flex flex-col gap-1">
            <Field
              label="Ajuste de volume (opcional)"
              name="volume_adjustment_l"
              value={adjustment}
              onChange={setAdjustment}
              unit="L"
              placeholder="Ex: -1500"
              step="1"
              min="-1000000"
            />
            <p className="text-[11px] text-ocean-400/60">
              Negativo para descontar prainha, degraus ou bancos; positivo para somar uma hidromassagem ligada.
            </p>
          </div>

          <div className="glass p-3 text-center" aria-live="polite">
            {geometry ? (
              <>
                <p className="text-xs text-ocean-400">Volume calculado</p>
                <p className="text-2xl font-bold text-white">{geometry.volumeLiters.toLocaleString("pt-BR")} L</p>
                <p className="text-[11px] text-ocean-400/70">
                  {(geometry.volumeLiters / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} m³ · área{" "}
                  {geometry.surfaceAreaM2.toLocaleString("pt-BR")} m² · profundidade média {geometry.avgDepthM.toLocaleString("pt-BR")} m
                </p>
              </>
            ) : (
              <p className="text-xs text-ocean-400/70">Preencha as medidas e ao menos uma profundidade para calcular o volume.</p>
            )}
          </div>
        </>
      )}

      <div className="flex flex-col gap-1">
        <label htmlFor="pool-installed" className={labelClass}>Data de instalação (opcional)</label>
        <input
          id="pool-installed"
          name="installed_at"
          type="date"
          value={installedAt}
          onChange={(e) => setInstalledAt(e.target.value)}
          className={inputClass}
        />
      </div>

      {error && (
        <p role="alert" className="text-sm text-status-danger bg-status-danger/10 px-3 py-2 rounded-lg">{error}</p>
      )}

      <button
        type="submit"
        disabled={pending || !dirty || !complete}
        aria-busy={pending}
        className="bg-ocean-700 hover:bg-ocean-600 disabled:opacity-50 text-white font-semibold py-3 rounded-xl transition-colors"
      >
        {pending ? "Salvando..." : isEdit ? "Salvar alterações" : "Criar piscina"}
      </button>
    </form>
  );
}
