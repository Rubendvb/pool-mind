import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fakeDb } from "@/test/fakeSupabase";

// Route of the daily push (Vercel Cron, GET + CRON_SECRET) and of the app's own
// call (POST with the session). web-push and both Supabase clients are mocked.

const sendNotification = vi.fn();
vi.mock("web-push", () => ({
  default: { setVapidDetails: vi.fn(), sendNotification: (...args: unknown[]) => sendNotification(...args) },
}));

let adminDb: ReturnType<typeof fakeDb>;
let userDb: ReturnType<typeof fakeDb> & { auth: { getUser: () => Promise<{ data: { user: { id: string } | null } }> } };
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => adminDb }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => userDb }));

const { GET, POST } = await import("../route");

const DAY = 864e5;
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());

function seed() {
  return fakeDb(
    {
      push_subscriptions: [
        { user_id: "A", endpoint: "https://fcm.googleapis.com/fcm/send/a", p256dh: "k", auth: "s" },
        { user_id: "B", endpoint: "https://updates.push.services.mozilla.com/wpush/v2/b", p256dh: "k", auth: "s" },
      ],
      memberships: [
        { user_id: "A", organization_id: "orgA" },
        { user_id: "B", organization_id: "orgB" },
      ],
      pool_shares: [],
      pools: [
        { id: "poolA", organization_id: "orgA" },
        { id: "poolB", organization_id: "orgB" },
      ],
      tasks: [
        { id: "t1", user_id: "A", next_due: today, status: "pendente" },
        { id: "t2", user_id: "A", next_due: today, status: "pendente" },
        { id: "t3", user_id: "B", next_due: today, status: "pendente" },
        { id: "t4", user_id: "B", next_due: "2999-01-01", status: "pendente" },
      ],
      measurements: [
        // A measured 10 days ago; B (another user's pool) measured today
        { pool_id: "poolA", measured_at: new Date(Date.now() - 10 * DAY).toISOString(), deleted_at: null },
        { pool_id: "poolB", measured_at: new Date().toISOString(), deleted_at: null },
      ],
    },
    { unique: { push_subscriptions: "endpoint" } }
  );
}

const cron = (secret = "s3cret") =>
  new Request("https://app.test/api/push/notify", { headers: { authorization: `Bearer ${secret}` } });

beforeEach(() => {
  vi.stubEnv("CRON_SECRET", "s3cret");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service");
  vi.stubEnv("VAPID_SUBJECT", "mailto:test@example.com");
  vi.stubEnv("NEXT_PUBLIC_VAPID_PUBLIC_KEY", "pub");
  vi.stubEnv("VAPID_PRIVATE_KEY", "priv");
  sendNotification.mockReset();
  // Each send resolves on a later tick, so the users' work interleaves like real I/O
  sendNotification.mockImplementation(() => new Promise((r) => setTimeout(r, 1)));
  adminDb = seed();
  userDb = Object.assign(seed(), { auth: { getUser: async () => ({ data: { user: null } }) } });
});

afterEach(() => vi.unstubAllEnvs());

describe("GET (Vercel Cron)", () => {
  it("sem o segredo → 401 e nada é enviado", async () => {
    expect((await GET(new Request("https://app.test/api/push/notify"))).status).toBe(401);
    expect((await GET(cron("errado"))).status).toBe(401);
    expect(sendNotification).not.toHaveBeenCalled();
  });

  it("segredo de tamanho diferente também → 401", async () => {
    expect((await GET(cron("s3cret-mais-longo"))).status).toBe(401);
  });

  it("sem VAPID configurado → 500", async () => {
    vi.stubEnv("VAPID_PRIVATE_KEY", "");
    expect((await GET(cron())).status).toBe(500);
  });

  it("soma os envios de todos os usuários (A: tarefas + medição; B: tarefas)", async () => {
    const res = await GET(cron());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ sent: 3 });
    expect(sendNotification).toHaveBeenCalledTimes(3);
  });

  it("lembrete de medição usa só as piscinas do próprio usuário", async () => {
    await GET(cron());
    const measurementQueries = adminDb.calls.filter((c) => c.table === "measurements");
    expect(measurementQueries.map((c) => c.filters.find((f) => f[0] === "pool_id")?.[2])).toEqual(
      expect.arrayContaining([["poolA"], ["poolB"]])
    );
    const payloads = sendNotification.mock.calls.map((c) => JSON.parse(c[1] as string));
    // B measured today: no measurement reminder for B
    expect(payloads.filter((p) => p.url === "/medicoes")).toHaveLength(1);
  });

  it("cada tipo de lembrete tem a própria tag (um não substitui o outro no aparelho)", async () => {
    await GET(cron());
    const tags = sendNotification.mock.calls.map((c) => JSON.parse(c[1] as string).tag);
    expect(new Set(tags)).toEqual(new Set(["tasks", "measurement"]));
  });

  it("erro temporário do serviço de push (500) não apaga a inscrição", async () => {
    sendNotification.mockRejectedValue(Object.assign(new Error("Server error"), { statusCode: 500 }));
    await GET(cron());
    expect(adminDb.tables.push_subscriptions).toHaveLength(2);
  });

  it("inscrição expirada (410/404) é apagada uma vez", async () => {
    sendNotification.mockImplementation(async (sub: { endpoint: string }) => {
      if (sub.endpoint.endsWith("/a")) throw Object.assign(new Error("Gone"), { statusCode: 410 });
    });
    await GET(cron());
    expect(adminDb.tables.push_subscriptions.map((s) => s.user_id)).toEqual(["B"]);
    const deletes = adminDb.calls.filter((c) => c.table === "push_subscriptions" && c.op === "delete");
    expect(deletes).toHaveLength(1);
  });
});

describe("POST (chamada do app)", () => {
  it("sem sessão → 401", async () => {
    const res = await POST(new Request("https://app.test/api/push/notify", { method: "POST" }));
    expect(res.status).toBe(401);
    expect(sendNotification).not.toHaveBeenCalled();
  });

  it("com sessão → envia só para o próprio usuário", async () => {
    userDb.auth.getUser = async () => ({ data: { user: { id: "B" } } });
    const res = await POST(new Request("https://app.test/api/push/notify", { method: "POST" }));
    expect(await res.json()).toEqual({ sent: 1 });
    expect(sendNotification.mock.calls[0][0]).toMatchObject({ endpoint: expect.stringContaining("mozilla") });
  });

  it("POST com o segredo do cron notifica todos", async () => {
    const res = await POST(
      new Request("https://app.test/api/push/notify", { method: "POST", headers: { authorization: "Bearer s3cret" } })
    );
    expect(await res.json()).toEqual({ sent: 3 });
  });
});
