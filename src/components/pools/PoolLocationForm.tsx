"use client";
import { useId, useState } from "react";
import { searchCities, setPoolLocation } from "@/app/(app)/piscinas/actions";
import { inputClass, labelClass, primaryButton, secondaryButton } from "@/components/pro/styles";
import { useToast } from "@/components/ui/Toast";
import type { City } from "@/lib/intelligence";

/** City of the pool, for the weather alerts. Managers only (checked on the server too) */
export function PoolLocationForm({ poolId, current }: { poolId: string; current: string | null }) {
  const id = useId();
  const { toast } = useToast();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cities, setCities] = useState<City[] | null>(null);

  async function run(task: () => Promise<{ error: string } | void>) {
    if (pending) return;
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
      toast(city ? "Cidade salva" : "Cidade removida");
    });

  return (
    <section className="glass p-4 flex flex-col gap-3">
      <div>
        <h2 className="text-sm font-semibold text-white">Alertas do clima</h2>
        <p className="text-xs text-ocean-400 mt-1">
          Com a cidade, o painel avisa sobre calor, sol forte e chuva. Só a cidade é usada, nunca o endereço: a busca e a
          posição aproximada (cerca de 1 km) vão para o serviço Open-Meteo.
        </p>
      </div>

      {current && (
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm text-white min-w-0 break-words"><span aria-hidden>📍 </span>{current}</p>
          <button type="button" disabled={pending} onClick={() => save(null)} className={secondaryButton}>
            Remover <span className="sr-only">a cidade {current}</span>
          </button>
        </div>
      )}

      <search>
        <form onSubmit={search} className="flex flex-col gap-2">
          <label htmlFor={id} className={labelClass}>{current ? "Trocar a cidade" : "Cidade da piscina"}</label>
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
          {cities.map((c, i) => (
            <li key={i}>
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
        <a href="https://www.geonames.org/" target="_blank" rel="noopener noreferrer" className="underline">GeoNames</a>.
      </p>
    </section>
  );
}
