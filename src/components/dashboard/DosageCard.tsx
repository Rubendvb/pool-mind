import Link from "next/link";
import type { DosageRecommendation, Product } from "@/types";
import { ApplyDosageButton } from "./ApplyDosageButton";

interface Props {
  dosages: DosageRecommendation[];
  products: Product[];
  measurementId: string | null;
}

const priorityBadge: Record<string, string> = {
  urgent: "bg-status-danger/20 text-status-danger border-status-danger/30",
  soon: "bg-status-warning/20 text-status-warning border-status-warning/30",
  ok: "bg-status-ok/20 text-status-ok border-status-ok/30",
};

export function DosageCard({ dosages, products, measurementId }: Props) {
  if (dosages.length === 0) {
    return (
      <div className="glass p-4 text-center">
        <span className="text-2xl">✨</span>
        <p className="text-sm text-ocean-300 mt-1">Nenhuma correção necessária!</p>
      </div>
    );
  }

  return (
    <div className="glass p-4 flex flex-col gap-3">
      <h3 className="text-sm font-semibold text-ocean-300 uppercase tracking-wider">
        Correções Recomendadas
      </h3>
      <p className="text-[11px] text-ocean-400/70 leading-snug">
        Estimativas baseadas nos dados informados. Não substituem o rótulo, a FDS/FISPQ do
        produto nem a avaliação de um profissional. Aplique um produto por vez, sem misturar.
      </p>
      {dosages.map((d, i) => {
        const matchedProduct = d.productId
          ? products.find((p) => p.id === d.productId)
          : undefined;

        return (
          <div key={i} className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-lg flex-shrink-0">{d.action === "add" ? "➕" : "🔽"}</span>
              <div className="min-w-0">
                <p className="text-sm font-medium text-white truncate">{d.product}</p>
                {d.action === "add" && d.amount > 0 && (
                  <p className="text-xs text-ocean-400">
                    {d.amount} {d.unit}
                    {d.ruleName && <span className="text-ocean-400/60"> · {d.ruleName}</span>}
                  </p>
                )}
                {d.action === "add" && d.blockedReason && (
                  <p className="text-xs text-status-warning">
                    ⚠️ {d.blockedReason}{" "}
                    <Link href="/produtos" className="underline">Ir para Produtos</Link>
                  </p>
                )}
                {d.action === "reduce" && (
                  <p className="text-xs text-ocean-400">Aguardar dissipação natural</p>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2 flex-shrink-0">
              {matchedProduct && d.action === "add" && (
                <ApplyDosageButton
                  dosage={d}
                  product={matchedProduct}
                  measurementId={measurementId}
                />
              )}
              <span
                className={`text-xs font-semibold px-2 py-0.5 rounded-full border ${
                  priorityBadge[d.priority]
                }`}
              >
                {d.priority === "urgent" ? "Urgente" : "Em breve"}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
