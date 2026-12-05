"use client";
import { useEffect, useId, useRef, useState } from "react";
import { searchCities, setPoolLocation } from "@/app/(app)/piscinas/actions";
import { inputClass, labelClass, primaryButton, secondaryButton } from "@/components/pro/styles";
import { useToast } from "@/components/ui/Toast";
import { getDeviceLocation } from "@/lib/geolocation-client";
import type { City } from "@/lib/intelligence";

/** Place of the pool (city or the device's position), for the weather alerts. Managers only (checked on the server too) */
export function PoolLocationForm({
  poolId,
  current,
  inModal = false,
  onSaved,
}: {
  poolId: string;
  current: string | null;
  /** The modal already has the card and the title */
  inModal?: boolean;
  onSaved?: () => void;
}) {
  const id = useId();
  const { toast } = useToast();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cities, setCities] = useState<City[] | null>(null);
  // Separate from `pending`: an ignored permission prompt must not block the search
  const [locating, setLocating] = useState(false);
  // Any other action (or leaving the page) makes a late position be ignored
  const locationRequest = useRef(0);
  useEffect(() => () => { locationRequest.current++; }, []);

  async function run(task: () => Promise<{ error: string } | void>) {
    if (pending) return;
    locationRequest.current++;
    setLocating(false);
    setPending(true);
    setError(null);
    try {
      const result = await task();
      if (result) setError(result.error);
    } catch {
      setError("Sem conexão com o servidor. Tente de novo.");
    } finally {
      setPending(false);
    }
  }

  function search(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const name = String(new FormData(e.currentTarget).get("city") ?? "");
    void run(async () => {
      setCities(null);
      const result = await searchCities(name);
      if ("error" in result) return result;
      setCities(result.cities);
    });
  }

  const save = (city: City | null) =>
    run(async () => {
      const result = await setPoolLocation(poolId, city);
      if (result) return result;
      setCities(null);
      toast(city ? "Local salvo" : "Local removido");
      onSaved?.();
    });

  async function locate() {
    const request = ++locationRequest.current;
    setLocating(true);
    setError(null);
    const result = await getDeviceLocation();
    if (request !== locationRequest.current) return;
    setLocating(false);
    if ("error" in result) setError(result.error);
    else await save(result);
  }

  return (
    <section className={inModal ? "flex flex-col gap-3" : "glass p-4 flex flex-col gap-3"}>
      <div>
        {!inModal && <h2 className="text-sm font-semibold text-white">Alertas do clima</h2>}
        <p className="text-xs text-ocean-400 mt-1">
          Com o local da piscina, o painel avisa sobre calor, sol forte e chuva. Guardamos só a posição aproximada (cerca de
          1 km), nunca o endereço. Ela e o nome buscado vão para o serviço Open-Meteo. Ao usar a localização do aparelho, a
          posição aproximada também vai para o serviço BigDataCloud, que informa o nome do lugar.
        </p>
      </div>

      {current && (
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm text-white min-w-0 break-words"><span aria-hidden>📍 </span>{current}</p>
          <button type="button" disabled={pending} onClick={() => save(null)} className={secondaryButton}>
            Remover <span className="sr-only">o local {current}</span>
          </button>
        </div>
      )}

      <div className="flex flex-col gap-2">
        <p id={`${id}-device`} className="text-xs text-ocean-400">
          Está na piscina agora? O aparelho marca o local uma única vez, sem acompanhar você. Quem tem acesso à piscina usa a
          mesma previsão.
        </p>
        <button
          type="button"
          onClick={locate}
          disabled={pending || locating}
          aria-busy={locating}
          aria-describedby={`${id}-device`}
          className={secondaryButton}
        >
          <span aria-hidden>📍 </span>{locating ? "Localizando…" : "Usar a localização do aparelho"}
        </button>
      </div>

      <search>
        <form onSubmit={search} className="flex flex-col gap-2">
          <label htmlFor={id} className={labelClass}>{current ? "Ou troque pelo nome da cidade" : "Ou busque a cidade da piscina"}</label>
          <div className="flex gap-2">
            <input
              id={id}
              name="city"
              type="search"
              required
              minLength={2}
              maxLength={80}
              enterKeyHint="search"
              autoComplete="address-level2"
              className={inputClass}
            />
            <button type="submit" disabled={pending} aria-busy={pending} className={primaryButton}>
              {pending ? "Aguarde…" : "Buscar"}
            </button>
          </div>
        </form>
      </search>

      {error && <p role="alert" className="text-sm text-status-danger"><span aria-hidden>⚠ </span>{error}</p>}
      {/* Always in the page, so the result count is announced */}
      <p role="status" className="text-xs text-ocean-300 empty:hidden">
        {cities === null
          ? ""
          : cities.length === 0
            ? "Nenhuma cidade encontrada. Confira o nome."
            : `${cities.length} ${cities.length === 1 ? "resultado" : "resultados"}. Toque na cidade para salvar.`}
      </p>
      {cities && cities.length > 0 && (
        <ul className="flex flex-col gap-2">
          {cities.map((c) => (
            <li key={`${c.latitude},${c.longitude},${c.label}`}>
              <button type="button" disabled={pending} onClick={() => save(c)} className={`${secondaryButton} w-full text-left`}>
                {c.label}
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="text-[11px] text-ocean-400">
        Busca por{" "}
        <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer" className="underline">Open-Meteo</a>, com
        dados de localização do{" "}
        <a href="https://www.geonames.org/" target="_blank" rel="noopener noreferrer" className="underline">GeoNames</a>. Nome do local do aparelho por{" "}
        <a href="https://www.bigdatacloud.com/" target="_blank" rel="noopener noreferrer" className="underline">BigDataCloud</a>.
      </p>
    </section>
  );
}
