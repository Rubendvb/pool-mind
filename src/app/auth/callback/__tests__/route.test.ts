import { describe, it, expect, vi, beforeEach } from "vitest";

const exchangeCodeForSession = vi.fn();
const verifyOtp = vi.fn();
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { exchangeCodeForSession, verifyOtp } }),
}));

const { GET } = await import("../route");
const { hasRecoveryGrant } = await import("@/lib/auth/recovery");

const request = (query: string) => GET(new Request(`https://app.test/auth/callback${query}`));
const call = async (query: string) => new URL((await request(query)).headers.get("location")!);
const ok = { data: { user: { id: "u1" }, session: {} }, error: null };
const failed = (code: string) => ({ data: { user: null, session: null }, error: { code, status: 400 } });

beforeEach(() => {
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-role-test");
  exchangeCodeForSession.mockReset().mockResolvedValue(ok);
  verifyOtp.mockReset().mockResolvedValue(ok);
});

describe("/auth/callback", () => {
  it("código válido → segue para o next", async () => {
    const to = await call("?code=abc&next=/redefinir-senha");
    expect(exchangeCodeForSession).toHaveBeenCalledWith("abc");
    expect(to.pathname).toBe("/redefinir-senha");
  });

  it("código inválido na redefinição → login com aviso e modo 'esqueci' (antes: ia para a página sem sessão)", async () => {
    exchangeCodeForSession.mockResolvedValue(failed("bad_code_verifier"));
    const to = await call("?code=abc&next=/redefinir-senha");
    expect(to.pathname).toBe("/login");
    expect(to.searchParams.get("erro")).toBe("link_senha");
    expect(to.searchParams.has("next")).toBe(false);
  });

  it("código inválido de confirmação → login com aviso, mantendo o convite", async () => {
    exchangeCodeForSession.mockResolvedValue(failed("flow_state_expired"));
    const to = await call("?code=abc&next=/convite/tok");
    expect(to.pathname).toBe("/login");
    expect(to.searchParams.get("erro")).toBe("link");
    expect(to.searchParams.get("next")).toBe("/convite/tok");
  });

  it("Supabase devolveu ?error= (link expirado) → login com aviso, sem trocar código", async () => {
    const to = await call("?error=access_denied&error_code=otp_expired&next=/redefinir-senha");
    expect(exchangeCodeForSession).not.toHaveBeenCalled();
    expect(to.searchParams.get("erro")).toBe("link_senha");
  });

  it("token_hash de recuperação (modelo de e-mail próprio) → verifyOtp", async () => {
    const to = await call("?token_hash=h1&type=recovery&next=/redefinir-senha");
    expect(verifyOtp).toHaveBeenCalledWith({ type: "recovery", token_hash: "h1" });
    expect(to.pathname).toBe("/redefinir-senha");
  });

  it("token_hash com tipo desconhecido → recusado", async () => {
    const to = await call("?token_hash=h1&type=admin&next=/redefinir-senha");
    expect(verifyOtp).not.toHaveBeenCalled();
    expect(to.pathname).toBe("/login");
  });

  it("link de recuperação trocado → prova assinada em cookie httpOnly, só para a página", async () => {
    const res = await request("?code=abc&next=/redefinir-senha");
    const cookie = res.cookies.get("pm_recovery");
    expect(cookie?.value).not.toBe("u1");
    expect(hasRecoveryGrant(cookie?.value, "u1")).toBe(true);
    expect(cookie).toMatchObject({ httpOnly: true, path: "/redefinir-senha", maxAge: 1800, sameSite: "lax" });
  });

  it("sem chave de assinatura no servidor → sessão criada, mas sem prova (a página só oferece o envio do link)", async () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    const res = await request("?code=abc&next=/redefinir-senha");
    expect(new URL(res.headers.get("location")!).pathname).toBe("/redefinir-senha");
    expect(res.cookies.get("pm_recovery")).toBeUndefined();
  });

  it("sem cookie de recuperação: confirmação de cadastro, acesso sem código ou link inválido", async () => {
    expect((await request("?code=abc&next=/convite/tok")).cookies.get("pm_recovery")).toBeUndefined();
    expect((await request("?next=/redefinir-senha")).cookies.get("pm_recovery")).toBeUndefined();
    exchangeCodeForSession.mockResolvedValue(failed("otp_expired"));
    expect((await request("?code=abc&next=/redefinir-senha")).cookies.get("pm_recovery")).toBeUndefined();
  });

  it("next externo é ignorado (redirecionamento aberto)", async () => {
    const to = await call("?code=abc&next=//evil.example/x");
    expect(to.origin).toBe("https://app.test");
    expect(to.pathname).toBe("/");
  });
});
