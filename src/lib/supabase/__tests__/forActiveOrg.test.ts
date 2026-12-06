import { beforeEach, describe, expect, it, vi } from "vitest";

const ORG_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ORG_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

let hint: string | null = null;
let active: { id: string; role: "owner" | "technician" } | null = null;

vi.mock("@/lib/supabase/user", () => ({ getCurrentUser: async () => ({ id: "user-1", email: null }) }));
vi.mock("@/lib/supabase/queries", () => ({
  getActiveOrgHint: async () => hint,
  getActiveOrg: async () => active && { ...active, name: "Empresa", kind: "business" },
  getBusinessOrgs: async () => (active ? [{ ...active, name: "Empresa", kind: "business" }] : []),
  getClients: vi.fn(),
  getOrgPools: vi.fn(),
  getProperties: vi.fn(),
  getTeam: vi.fn(),
}));

describe("forActiveOrg", () => {
  beforeEach(() => {
    hint = null;
    active = { id: ORG_A, role: "owner" };
  });

  it("starts with the cookie's company and reuses it when the context confirms it", async () => {
    const { forActiveOrg } = await import("../proContext");
    hint = ORG_A;
    const load = vi.fn(async (orgId: string, userId: string) => `${orgId}/${userId}`);
    await expect(forActiveOrg(load)).resolves.toBe(`${ORG_A}/user-1`);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("loads again with the right company when the cookie is stale", async () => {
    const { forActiveOrg } = await import("../proContext");
    hint = ORG_B; // the user left that company
    const load = vi.fn(async (orgId: string) => orgId);
    await expect(forActiveOrg(load)).resolves.toBe(ORG_A);
    expect(load.mock.calls.map(([id]) => id)).toEqual([ORG_B, ORG_A]);
  });

  it("returns null without a company", async () => {
    const { forActiveOrg } = await import("../proContext");
    active = null;
    hint = ORG_A;
    await expect(forActiveOrg(async () => "x")).resolves.toBeNull();
  });

  it("asks the context to save the cookie only when it doesn't match", async () => {
    const { getProContext } = await import("../proContext");
    hint = ORG_A;
    expect((await getProContext())?.rememberOrg).toBe(false);
    hint = null;
    expect((await getProContext())?.rememberOrg).toBe(true);
  });
});
