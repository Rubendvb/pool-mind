import { beforeEach, describe, expect, it, vi } from "vitest";

const DAY = 86_400_000;
let lastCya: { cya: number; measured_at: string } | null = null;
const rpcSince: string[] = [];

// Any query chain resolves to the last CYA reading; the RPC records where it started
vi.mock("@/lib/supabase/server", () => {
  const chain: Record<string, unknown> = {};
  for (const m of ["select", "eq", "is", "not", "order", "limit"]) chain[m] = () => chain;
  chain.maybeSingle = async () => ({ data: lastCya, error: null });
  return {
    createClient: async () => ({
      from: () => chain,
      rpc: async (_name: string, args: { p_since: string }) => {
        rpcSince.push(args.p_since);
        return { data: [], error: null };
      },
    }),
  };
});

describe("getCyaInputs", () => {
  beforeEach(() => {
    lastCya = null;
    rpcSince.length = 0;
  });

  it("asks for the reading and the window's applications together (one round trip)", async () => {
    const { getCyaInputs } = await import("../queries/treatment");
    lastCya = { cya: 40, measured_at: new Date(Date.now() - 10 * DAY).toISOString() };
    const inputs = await getCyaInputs("pool");
    expect(inputs.lastCya).toEqual({ value: 40, measured_at: lastCya.measured_at });
    expect(rpcSince).toHaveLength(1);
    // The window (180 days) starts before the reading: estimateCya drops what came before it
    expect(new Date(rpcSince[0]).getTime()).toBeLessThan(new Date(lastCya.measured_at).getTime());
  });

  it("asks again from the reading when it is older than the window", async () => {
    const { getCyaInputs } = await import("../queries/treatment");
    lastCya = { cya: 30, measured_at: new Date(Date.now() - 400 * DAY).toISOString() };
    await getCyaInputs("pool");
    expect(rpcSince).toHaveLength(2);
    expect(rpcSince[1]).toBe(lastCya.measured_at);
  });

  it("uses the window when CYA was never measured", async () => {
    const { getCyaInputs } = await import("../queries/treatment");
    const inputs = await getCyaInputs("pool");
    expect(inputs.lastCya).toBeNull();
    expect(rpcSince).toHaveLength(1);
  });
});
