import { PoolSwitcher } from "./PoolSwitcher";
import { getPoolAccessMap } from "@/lib/supabase/queries";

/** PoolSwitcher with shared pools marked (server component: reads the access map) */
export async function ActivePoolSwitcher({ pools, activeId }: { pools: { id: string; name: string }[]; activeId: string }) {
  const access = await getPoolAccessMap();
  const sharedIds = access ? pools.filter((p) => access[p.id] && access[p.id] !== "manage").map((p) => p.id) : [];
  return <PoolSwitcher pools={pools} activeId={activeId} sharedIds={sharedIds} />;
}
