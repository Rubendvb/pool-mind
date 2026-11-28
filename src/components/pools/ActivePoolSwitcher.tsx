import { PoolSwitcher } from "./PoolSwitcher";
import { getMyOrganizations, getPoolAccessMap } from "@/lib/supabase/queries";

/**
 * PoolSwitcher with shared pools marked and, when the user also works for a
 * company (Fase 13), pools grouped by personal / company / shared.
 */
export async function ActivePoolSwitcher({
  pools,
  activeId,
}: {
  pools: { id: string; name: string; organization_id?: string }[];
  activeId: string;
}) {
  const [access, orgs] = await Promise.all([getPoolAccessMap(), getMyOrganizations()]);
  const sharedIds = access ? pools.filter((p) => access[p.id] && access[p.id] !== "manage").map((p) => p.id) : [];
  const groupOf = Object.fromEntries(
    pools.map((p) => {
      const org = orgs.find((o) => o.id === p.organization_id);
      return [p.id, !org ? "Compartilhadas comigo" : org.kind === "personal" ? "Minhas piscinas" : org.name];
    })
  );
  return <PoolSwitcher pools={pools} activeId={activeId} sharedIds={sharedIds} groupOf={groupOf} />;
}
