import { describe, it, expect, vi, beforeEach } from "vitest";
import { fakeDb, type FakeDbOptions } from "@/test/fakeSupabase";
import { isAllowedPushEndpoint } from "@/lib/validation/schemas";

let db: ReturnType<typeof fakeDb> & { auth: { getUser: () => Promise<{ data: { user: { id: string } | null } }> } };
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => db }));

const { POST, DELETE } = await import("../route");

const FCM = "https://fcm.googleapis.com/fcm/send/abc123";
const valid = { endpoint: FCM, expirationTime: null, keys: { p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM", auth: "tBHItJI5svbpez7KI4CCXg" } };

function setup(user: string | null, options: FakeDbOptions = {}) {
  db = Object.assign(fakeDb({ push_subscriptions: [] }, { unique: { push_subscriptions: "endpoint" }, ...options }), {
    auth: { getUser: async () => ({ data: { user: user ? { id: user } : null } }) },
  });
}

const req = (method: string, body: unknown) =>
  new Request("https://app.test/api/push/subscribe", {
    method,
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

beforeEach(() => setup("u1"));

describe("isAllowedPushEndpoint", () => {
  it.each([
    "https://fcm.googleapis.com/fcm/send/x",
    "https://android.googleapis.com/gcm/send/x",
    "https://updates.push.services.mozilla.com/wpush/v2/x",
    "https://web.push.apple.com/QFx",
    "https://wns2-par02p.notify.windows.com/w/?token=x",
  ])("aceita %s", (url) => expect(isAllowedPushEndpoint(url)).toBe(true));

  it.each([
    "http://fcm.googleapis.com/fcm/send/x", // sem TLS
    "https://fcm.googleapis.com:8443/x", // porta
    "https://evil.example/fcm.googleapis.com",
    "https://fcm.googleapis.com.evil.example/x",
    "https://169.254.169.254/latest/meta-data",
    "https://localhost/x",
    "https://user:pass@fcm.googleapis.com/x",
    "notaurl",
  ])("recusa %s", (url) => expect(isAllowedPushEndpoint(url)).toBe(false));
});

describe("POST /api/push/subscribe", () => {
  it("sem sessão → 401", async () => {
    setup(null);
    expect((await POST(req("POST", valid))).status).toBe(401);
  });

  it("JSON inválido → 400 (antes: exceção e 500)", async () => {
    expect((await POST(req("POST", "{nope"))).status).toBe(400);
  });

  it("sem keys → 400 (antes: TypeError e 500)", async () => {
    expect((await POST(req("POST", { endpoint: FCM }))).status).toBe(400);
  });

  it("endpoint fora dos serviços de push → 400 e nada gravado", async () => {
    const res = await POST(req("POST", { ...valid, endpoint: "https://169.254.169.254/x" }));
    expect(res.status).toBe(400);
    expect(db.tables.push_subscriptions).toHaveLength(0);
  });

  it("válido → grava com o usuário da sessão (nunca o do corpo)", async () => {
    const res = await POST(req("POST", { ...valid, user_id: "outro" }));
    expect(res.status).toBe(200);
    expect(db.tables.push_subscriptions).toEqual([
      { user_id: "u1", endpoint: FCM, p256dh: valid.keys.p256dh, auth: valid.keys.auth },
    ]);
  });

  it("endpoint de outra conta (RLS 42501) → 409 para o navegador renovar a inscrição", async () => {
    setup("u1", { errors: { "push_subscriptions.upsert": { code: "42501", message: "new row violates row-level security policy" } } });
    const res = await POST(req("POST", valid));
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("ENDPOINT_TAKEN");
  });

  it("erro do banco → 500 com mensagem em pt-BR, sem detalhes internos", async () => {
    setup("u1", { errors: { "push_subscriptions.upsert": { code: "XX000", message: "relation push_subscriptions ..." } } });
    const res = await POST(req("POST", valid));
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toMatch(/relation/);
  });
});

describe("DELETE /api/push/subscribe", () => {
  it("sem sessão → 401", async () => {
    setup(null);
    expect((await DELETE(req("DELETE", { endpoint: FCM }))).status).toBe(401);
  });

  it("corpo inválido → 400", async () => {
    expect((await DELETE(req("DELETE", "x"))).status).toBe(400);
    expect((await DELETE(req("DELETE", {}))).status).toBe(400);
  });

  it("remove a inscrição do endpoint", async () => {
    db.tables.push_subscriptions.push({ user_id: "u1", endpoint: FCM });
    expect((await DELETE(req("DELETE", { endpoint: FCM }))).status).toBe(200);
    expect(db.tables.push_subscriptions).toHaveLength(0);
  });

  it("erro do banco → 500 (antes: ignorado, respondia ok)", async () => {
    setup("u1", { errors: { "push_subscriptions.delete": { message: "boom" } } });
    expect((await DELETE(req("DELETE", { endpoint: FCM }))).status).toBe(500);
  });
});
