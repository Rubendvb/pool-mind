"use client";
import { useState, useId } from "react";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { addMeasurement } from "@/app/(app)/medicoes/actions";
import { AdvancedMeasurementFields } from "./AdvancedMeasurementFields";

// The upload brings the Supabase browser client (~240 KB): loaded only when a photo is
// chosen, not with every page that has the "+ Nova" button
const loadPhotos = () => import("@/lib/photos-client");

interface Props {
  poolId: string;
  poolVolume: number;
  /** Only pool managers change the volume (shared pools: read-only field) */
  canEditVolume?: boolean;
}

const fields = [
  { name: "ph", label: "pH", min: "0", max: "14", step: "0.1", placeholder: "7.2 – 7.6", required: true },
  { name: "chlorine", label: "Cloro Livre (mg/L)", min: "0", max: "20", step: "0.1", placeholder: "1.0 – 3.0", required: true },
  { name: "alkalinity", label: "Alcalinidade (ppm)", min: "0", max: "500", step: "1", placeholder: "80 – 120", required: true },
  { name: "hardness", label: "Dureza cálcica (mg/L) — opcional", min: "1", max: "1000", step: "1", placeholder: "200 – 400", required: false },
];

function localDatetimeValue() {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

export function NewMeasurementButton({ poolId, poolVolume, canEditVolume = true }: Props) {
  const fieldId = useId();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const { toast } = useToast();

  function choosePhoto(file: File | null) {
    if (preview) URL.revokeObjectURL(preview);
    setPhoto(file);
    setPreview(file ? URL.createObjectURL(file) : null);
    // Starts downloading the upload code while the user fills in the form
    if (file) loadPhotos().catch(() => {});
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPending(true);
    setError(null);

    const formData = new FormData(e.currentTarget);
    // Convert datetime-local string (no timezone) to ISO with browser's local timezone
    const raw = formData.get("measured_at") as string;
    if (raw) formData.set("measured_at", new Date(raw).toISOString());

    let uploadedPath: string | null = null;
    const photos = photo ? await loadPhotos().catch(() => null) : null;
    if (photo && !photos) {
      setError("Não foi possível enviar a foto. Verifique a conexão e tente de novo.");
      setPending(false);
      return;
    }
    if (photo && photos) {
      const upload = await photos.uploadMeasurementPhoto(photo);
      if ("error" in upload) {
        setError(upload.error);
        setPending(false);
        return;
      }
      uploadedPath = upload.path;
      formData.set("image_path", upload.path);
    }

    const result = await addMeasurement(poolId, formData);
    if (result?.error) {
      if (uploadedPath && photos) await photos.removeMeasurementPhoto(uploadedPath);
      setError(result.error);
      setPending(false);
    } else {
      setOpen(false);
      setPending(false);
      choosePhoto(null);
      toast("Medição salva!");
    }
  }

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="glass px-4 py-2 text-sm font-semibold text-ocean-300 hover:text-white transition-colors rounded-xl"
      >
        + Nova
      </button>

      <Modal open={open} onClose={() => setOpen(false)} title="Nova Medição">
        <form onSubmit={handleSubmit} className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <label htmlFor={`${fieldId}-measured_at`} className="text-xs text-ocean-400 font-medium">Data e hora da medição</label>
            <input
              id={`${fieldId}-measured_at`}
              name="measured_at"
              type="datetime-local"
              defaultValue={localDatetimeValue()}
              required
              className="glass px-3 py-2.5 text-white outline-none focus:ring-1 focus:ring-ocean-500 rounded-xl text-sm"
            />
          </div>
          <div className="border-t border-white/10 my-1" />
          <div className="flex flex-col gap-1">
            <label htmlFor={`${fieldId}-pool_volume`} className="text-xs text-ocean-400 font-medium">Volume atual da piscina (L)</label>
            <input
              id={`${fieldId}-pool_volume`}
              name="pool_volume"
              type="number"
              min="1"
              step="1"
              defaultValue={poolVolume}
              required
              readOnly={!canEditVolume}
              aria-readonly={!canEditVolume}
              className="glass px-3 py-2.5 text-white placeholder-ocean-400/50 outline-none focus:ring-1 focus:ring-ocean-500 rounded-xl text-sm read-only:opacity-60"
            />
            <p className="text-xs text-ocean-400/60 mt-0.5">
              {canEditVolume
                ? "Ajuste o volume caso a piscina esteja com mais ou menos água antes de calcular as dosagens."
                : "Piscina compartilhada: só quem administra altera o volume."}
            </p>
          </div>
          <div className="border-t border-white/10 my-1" />
          <div className="grid grid-cols-2 gap-3">
            {fields.map((f) => (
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
                  required={f.required}
                  className="glass px-3 py-2.5 text-white placeholder-ocean-400/50 outline-none focus:ring-1 focus:ring-ocean-500 rounded-xl text-sm"
                />
              </div>
            ))}
          </div>
          <AdvancedMeasurementFields />
          <div className="flex flex-col gap-1">
            <label htmlFor="measurement-photo" className="text-xs text-ocean-400 font-medium">
              Foto da fita ou da água (opcional)
            </label>
            <input
              id="measurement-photo"
              type="file"
              accept="image/*"
              capture="environment"
              onChange={(e) => choosePhoto(e.target.files?.[0] ?? null)}
              className="text-xs text-ocean-300 file:mr-3 file:px-3 file:py-2 file:rounded-xl file:border-0 file:bg-ocean-700 file:text-white file:text-xs"
            />
            {preview && (
              <div className="flex items-center gap-3 mt-1">
                {/* eslint-disable-next-line @next/next/no-img-element -- local object URL preview */}
                <img src={preview} alt="Prévia da foto selecionada" className="w-16 h-16 object-cover rounded-lg" />
                <button type="button" onClick={() => choosePhoto(null)} className="text-xs text-ocean-400 underline">
                  Remover foto
                </button>
              </div>
            )}
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={`${fieldId}-notes`} className="text-xs text-ocean-400 font-medium">Observações (opcional)</label>
            <input
              id={`${fieldId}-notes`}
              name="notes"
              type="text"
              placeholder="Ex: Após chuva forte"
              className="glass px-3 py-2.5 text-white placeholder-ocean-400/50 outline-none focus:ring-1 focus:ring-ocean-500 rounded-xl text-sm"
            />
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
            {pending ? "Salvando..." : "Salvar medição"}
          </button>
        </form>
      </Modal>
    </>
  );
}
