import { notFound } from "next/navigation";
import Link from "next/link";
import { Header } from "@/components/layout/Header";
import { PoolForm } from "@/components/pools/PoolForm";
import { DeletePoolButton } from "@/components/pools/DeletePoolButton";
import { getPools } from "@/lib/supabase/queries";

export default async function PiscinaDetalhesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // RLS: getPools only returns the user's pools, so a foreign id is simply not found
  const pool = (await getPools()).find((p) => p.id === id);
  if (!pool) notFound();

  return (
    <main className="pb-24 max-w-lg mx-auto w-full">
      <Header
        title={pool.name}
        subtitle={<Link href="/piscinas" className="hover:underline">← Minhas piscinas</Link>}
      />
      <div className="px-4 flex flex-col gap-4">
        <div className="glass-strong p-5">
          <PoolForm pool={pool} />
        </div>
        <DeletePoolButton poolId={pool.id} poolName={pool.name} />
      </div>
    </main>
  );
}
