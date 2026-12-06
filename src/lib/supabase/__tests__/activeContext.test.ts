import { beforeEach, describe, expect, it, vi } from "vitest";

// ─── forActivePool ──────────────────────────────────────────────────────────

const cookieValues = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (cookieValues.has(name) ? { value: cookieValues.get(name)! } : undefined) }),
}));

let poolRows: { id: string; organization_id: string }[] = [];
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: () => ({ select: () => ({ order: async () => ({ data: poolRows }) }) }),
  }),
}));

const personalOrg = vi.fn(async () => "org-personal");
vi.mock("@/lib/supabase/queries/fieldService", () => ({ getPersonalOrgId: () => personalOrg() }));

const POOL_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const POOL_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

describe("forActivePool", () => {
  beforeEach(() => {
    cookieValues.clear();
    poolRows = [
      { id: POOL_A, organization_id: "org-personal" },
      { id: POOL_B, organization_id: "org-personal" },
    ];
  });

  it("starts with the cookie's pool and reuses it when getPool confirms it", async () => {
    const { forActivePool } = await import("../queries/pools");
    cookieValues.set("active_pool_id", POOL_B);
    const load = vi.fn(async (id: string) => `data of ${id}`);
    await expect(forActivePool(load)).resolves.toBe(`data of ${POOL_B}`);
    expect(load).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledWith(POOL_B);
  });

  it("loads again with the right pool when the cookie is stale", async () => {
    const { forActivePool } = await import("../queries/pools");
    cookieValues.set("active_pool_id", "cccccccc-cccc-4ccc-8ccc-cccccccccccc"); // no longer visible
    const load = vi.fn(async (id: string) => `data of ${id}`);
    await expect(forActivePool(load)).resolves.toBe(`data of ${POOL_A}`);
    expect(load.mock.calls.map(([id]) => id)).toEqual(["cccccccc-cccc-4ccc-8ccc-cccccccccccc", POOL_A]);
  });

  it("ignores a stale early read that fails", async () => {
    const { forActivePool } = await import("../queries/pools");
    cookieValues.set("active_pool_id", "cccccccc-cccc-4ccc-8ccc-cccccccccccc");
    const load = vi.fn(async (id: string) => {
      if (id !== POOL_A) throw new Error("not visible");
      return "ok";
    });
    await expect(forActivePool(load)).resolves.toBe("ok");
  });

  it("does not guess without a valid cookie", async () => {
    const { forActivePool } = await import("../queries/pools");
    cookieValues.set("active_pool_id", "not-a-uuid");
    const load = vi.fn(async (id: string) => id);
    await expect(forActivePool(load)).resolves.toBe(POOL_A);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("returns null without pools", async () => {
    const { forActivePool } = await import("../queries/pools");
    poolRows = [];
    cookieValues.set("active_pool_id", POOL_A);
    await expect(forActivePool(async () => "x")).resolves.toBeNull();
  });
});
