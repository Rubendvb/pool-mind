import { describe, it, expect, vi, beforeEach } from "vitest";

const auth = {
  signInWithPassword: vi.fn(),
  signUp: vi.fn(),
  resetPasswordForEmail: vi.fn(),
};
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const redirect = vi.fn((url: string) => {
  throw new Error(`NEXT_REDIRECT ${url}`);
});
vi.mock("next/navigation", () => ({ redirect: (url: string) => redirect(url) }));
const log = vi.fn();
vi.mock("@/lib/logger", () => ({ log: (e: unknown) => log(e) }));

const { requestPasswordReset, signInWithEmail, signUpWithEmail } = await import("../actions");

const form = (entries: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(entries)) fd.set(k, v);
  return fd;
};

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://app.test");
  for (const fn of Object.values(auth)) fn.mockReset();
  log.mockReset();
});

describe("requestPasswordReset", () => {
  it("e-mail inválido → erro, sem chamar o Supabase", async () => {
    expect(await requestPasswordReset(form({ email: "x" }))).toHaveProperty("error");
    expect(auth.resetPasswordForEmail).not.toHaveBeenCalled();
  });

  it("envia com retorno para /auth/callback → /redefinir-senha e resposta genérica", async () => {
    auth.resetPasswordForEmail.mockResolvedValue({ error: null });
    const result = await requestPasswordReset(form({ email: "Ana@Example.com " }));
    const [email, options] = auth.resetPasswordForEmail.mock.calls[0];
    expect(email).toBe("ana@example.com");
    const url = new URL(options.redirectTo);
    expect(url.origin + url.pathname).toBe("https://app.test/auth/callback");
    expect(url.searchParams.get("next")).toBe("/redefinir-senha");
    expect(result).toEqual({ message: expect.stringMatching(/Se houver uma conta/) });
  });

  it("limite de envio → mensagem em pt-BR; log sem o e-mail", async () => {
    auth.resetPasswordForEmail.mockResolvedValue({
      error: { code: "over_email_send_rate_limit", status: 429, message: "rate limit for ana@example.com" },
    });
    expect(await requestPasswordReset(form({ email: "ana@example.com" }))).toEqual({
      error: expect.stringMatching(/Aguarde/),
    });
    expect(JSON.stringify(log.mock.calls)).not.toContain("ana@example.com");
  });
});

describe("signInWithEmail / signUpWithEmail", () => {
  it("credenciais erradas → pt-BR (antes: 'Invalid login credentials')", async () => {
    auth.signInWithPassword.mockResolvedValue({
      error: { code: "invalid_credentials", status: 400, message: "Invalid login credentials" },
    });
    expect(await signInWithEmail(form({ email: "a@b.com", password: "123456" }))).toEqual({
      error: "E-mail ou senha incorretos.",
    });
  });

  it("login certo → redireciona para o next seguro", async () => {
    auth.signInWithPassword.mockResolvedValue({ error: null });
    await expect(signInWithEmail(form({ email: "a@b.com", password: "123456", next: "//evil.example" }))).rejects.toThrow(
      "NEXT_REDIRECT /"
    );
  });

  it("cadastro mantém o convite no link de confirmação", async () => {
    auth.signUp.mockResolvedValue({ error: null });
    await signUpWithEmail(form({ email: "a@b.com", password: "123456", next: "/convite/abc" }));
    const url = new URL(auth.signUp.mock.calls[0][0].options.emailRedirectTo);
    expect(url.searchParams.get("next")).toBe("/convite/abc");
  });
});
