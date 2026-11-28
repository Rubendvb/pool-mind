"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { cachePages } from "@/lib/offline/cache";

/**
 * Keeps today's open visits available offline: stores their pages in the SW
 * cache and prefetches the route code. Runs once per load, only online.
 */
export function OfflinePrep({ urls }: { urls: string[] }) {
  const router = useRouter();
  const [ready, setReady] = useState<number | null>(null);
  const key = urls.join("|");

  useEffect(() => {
    if (!key || !navigator.onLine) return;
    const list = key.split("|");
    list.forEach((u) => router.prefetch(u));
    cachePages(list).then((n) => setReady(n));
  }, [key, router]);

  if (!urls.length || ready === null) return null;
  return (
    <p className="text-[11px] text-ocean-400 text-center" role="status">
      {ready > 0 ? (
        <><span aria-hidden>📶 </span>{ready} de {urls.length} atendimento(s) de hoje disponíveis sem internet neste aparelho.</>
      ) : (
        "Para usar sem internet, abra cada atendimento uma vez com conexão."
      )}
    </p>
  );
}
