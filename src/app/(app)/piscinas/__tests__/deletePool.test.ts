import { describe, it, expect, vi, beforeEach } from "vitest";
import { fakeDb } from "@/test/fakeSupabase";

const ME = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const POOL = "33333333-3333-4333-8333-333333333333";
const photo = (owner: string, n: number) => `${owner}/4444444${n}-4444-4444-8444-444444444444.jpg`;

let db: ReturnType<typeof fakeDb> & {
  auth: { getUser: () => Promise<{ data: { user: { id: string } } }> };
  storage: { from: (bucket: string) => { remove: (paths: string[]) => Promise<{ error: { message: string } | null }> } };
};
const remove = vi.fn<(paths: string[]) => Promise<{ error: { message: string } | null }>>(async () => ({ error: null }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => db }));
vi.mock("@/lib/supabase/access", () => ({ requirePoolAccess: async () => ({ ok: true, userId: ME, access: "manage" }) }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, delete: vi.fn() }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  },
  RedirectType: { replace: "replace" },
}));
vi.mock("@/lib/logger", () => ({ log: vi.fn() }));

const { deletePool } = await import("../actions");

beforeEach(() => {
  remove.mockClear();
  db = Object.assign(
    fakeDb({
      pools: [{ id: POOL, name: "Casa" }],
      measurements: [
        { pool_id: POOL, image_url: photo(ME, 1) },
        { pool_id: POOL, image_url: photo(OTHER, 2) }, // sent by another member
        { pool_id: POOL, image_url: null },
        { pool_id: POOL, image_url: "../../etc/passwd" }, // never a valid path
        { pool_id: "outra", image_url: photo(ME, 3) }, // another pool
      ],
    }),
    {
      auth: { getUser: async () => ({ data: { user: { id: ME } } }) },
      storage: { from: () => ({ remove }) },
    }
  );
});

describe("deletePool", () => {
  it("nome errado → nada é apagado", async () => {
    expect(await deletePool(POOL, "Outra")).toHaveProperty("error");
    expect(db.tables.pools).toHaveLength(1);
    expect(remove).not.toHaveBeenCalled();
  });

  it("apaga a piscina e só as fotos do próprio usuário desta piscina", async () => {
    await expect(deletePool(POOL, " Casa ")).rejects.toThrow("NEXT_REDIRECT /piscinas");
    expect(db.tables.pools).toHaveLength(0);
    expect(remove).toHaveBeenCalledWith([photo(ME, 1)]);
  });

  it("falha no Storage não desfaz nem bloqueia a exclusão", async () => {
    remove.mockResolvedValueOnce({ error: { message: "storage down" } });
    await expect(deletePool(POOL, "Casa")).rejects.toThrow("NEXT_REDIRECT /piscinas");
    expect(db.tables.pools).toHaveLength(0);
  });
});
