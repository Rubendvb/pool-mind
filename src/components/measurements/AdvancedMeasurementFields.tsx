import { useId } from "react";
import type { Measurement } from "@/types";

const inputClass =
  "glass px-3 py-2.5 text-white placeholder-ocean-400/50 outline-none focus:ring-1 focus:ring-ocean-500 rounded-xl text-sm";

const FIELDS = [
  { name: "total_chlorine", label: "Cloro total (mg/L)", min: "0", max: "20", step: "0.1", placeholder: "Ex: 1.8" },
  { name: "cya", label: "Estabilizante — CYA (ppm)", min: "0", max: "500", step: "1", placeholder: "30 – 50" },
  { name: "temperature", label: "Temperatura da água (°C)", min: "-5", max: "50", step: "0.5", placeholder: "Ex: 27" },
] as const;

/**
 * Optional parameters (Phase 8). Rendered in both the new and the edit form so that
 * editing a measurement never wipes values saved earlier.
 */
export function AdvancedMeasurementFields({ measurement }: { measurement?: Measurement }) {
  const fieldId = useId();
  const hasValues =
    measurement != null &&
    [measurement.total_chlorine, measurement.cya, measurement.temperature].some((v) => v != null);

  return (
    <details open={hasValues} className="group">
      <summary className="text-xs text-ocean-400 font-medium cursor-pointer select-none">
        Parâmetros avançados (opcional)
      </summary>
      <p className="text-[11px] text-ocean-400/60 mt-1">
        Cloro total revela o cloro combinado (cloraminas). O estabilizante ajusta o cloro mínimo ideal.
      </p>
      <div className="grid grid-cols-2 gap-3 mt-2">
        {FIELDS.map((f) => (
          <div key={f.name} className="flex flex-col gap-1">
            <label htmlFor={`${fieldId}-${f.name}`} className="text-xs text-ocean-400 font-medium">{f.label}</label>
            <input
              id={`${fieldId}-${f.name}`}
              name={f.name}
              type="number"
              min={f.min}
              max={f.max}
              step={f.step}
              placeholder={f.placeholder}
              defaultValue={measurement?.[f.name] ?? ""}
              className={inputClass}
            />
          </div>
        ))}
      </div>
    </details>
  );
}
