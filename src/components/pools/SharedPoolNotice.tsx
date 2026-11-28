import { ACCESS_LABEL, canManage, type PoolAccess } from "@/lib/sharing";

/** Banner on pool-scoped pages when the active pool is shared with the user */
export function SharedPoolNotice({ access }: { access: PoolAccess | null }) {
  if (access === null || canManage(access)) return null;
  return (
    <p role="status" className="glass border border-ocean-500/30 px-3 py-2 text-xs text-ocean-300 rounded-xl">
      <span aria-hidden>👥 </span>
      Piscina compartilhada com você · <strong className="text-white">{ACCESS_LABEL[access]}</strong>
      {access === "read" ? " — você acompanha, mas não registra nada." : " — o estoque usado nas aplicações é o seu."}
    </p>
  );
}
