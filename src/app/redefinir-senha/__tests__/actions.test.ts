import { describe, it, expect, vi, beforeEach } from "vitest";

const auth = {
  getUser: vi.fn(),
  updateUser: vi.fn(),
  signOut: vi.fn(),
  resetPasswordForEmail: vi.fn(),
};
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth }) }));
vi.mock("@/lib/logger", () => ({ log: vi.fn() }));
let recoveryCookie: string | undefined;
const deleteCookie = vi.fn();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (name === "pm_recovery" && recoveryCookie ? { name, value: recoveryCookie } : undefined),
    delete: deleteCookie,
  }),
}));

const { sendPasswordResetLink, updatePassword } = await import("../actions");
const { createRecoveryToken } = await import("@/lib/auth/recovery");

const form = (password?: string) => {
  const fd = new FormData();
  if (password !== undefined) fd.set("password", password);
  return fd;
};

beforeEach(() => {
  for (const fn of Object.values(auth)) fn.mockReset();
  deleteCookie.mockReset();
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-role-test");
  recoveryCookie = createRecoveryToken("u1")!;
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://app.test");
  auth.getUser.mockResolvedValue({ data: { user: { id: "u1", email: "ana@example.com" } } });
  auth.updateUser.mockResolvedValue({ error: null });
  auth.signOut.mockResolvedValue({ error: null });
  auth.resetPasswordForEmail.mockResolvedValue({ error: null });
});

describe("updatePassword", () => {
  it.each([[undefined], [""], ["12345"], ["x".repeat(73)]])("senha inválida (%s) → erro, nada muda", async (pw) => {
    expect(await updatePassword(form(pw))).toHaveProperty("error");
    expect(auth.updateUser).not.toHaveBeenCalled();
  });

  it("sem sessão → erro", async () => {
    auth.getUser.mockResolvedValue({ data: { user: null } });
    expect(await updatePassword(form("nova-senha"))).toEqual({ error: expect.stringMatching(/Sessão expirada/) });
    expect(auth.updateUser).not.toHaveBeenCalled();
  });

  it("sessão sem link de recuperação (ex.: celular desbloqueado) → não troca a senha", async () => {
    recoveryCookie = undefined;
    expect(await updatePassword(form("nova-senha"))).toEqual({ error: expect.stringMatching(/link que enviamos por e-mail/) });
    expect(auth.updateUser).not.toHaveBeenCalled();
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it("cookie forjado com o id do usuário (conhecido por quem tem a sessão) → não troca a senha", async () => {
    recoveryCookie = "u1";
    expect(await updatePassword(form("nova-senha"))).toHaveProperty("error");
    expect(auth.updateUser).not.toHaveBeenCalled();
  });

  it("cookie de recuperação de outra conta → não troca a senha", async () => {
    recoveryCookie = createRecoveryToken("u2")!;
    expect(await updatePassword(form("nova-senha"))).toHaveProperty("error");
    expect(auth.updateUser).not.toHaveBeenCalled();
  });

  it("com o link: troca a senha, consome o link e encerra só as outras sessões", async () => {
    expect(await updatePassword(form("nova-senha"))).toEqual({ message: expect.stringMatching(/Senha alterada/) });
    expect(auth.updateUser).toHaveBeenCalledWith({ password: "nova-senha" });
    expect(deleteCookie).toHaveBeenCalledWith({ name: "pm_recovery", path: "/redefinir-senha" });
    expect(auth.signOut).toHaveBeenCalledWith({ scope: "others" });
  });

  it("mesma senha → mensagem em pt-BR; o link continua valendo", async () => {
    auth.updateUser.mockResolvedValue({ error: { code: "same_password", status: 422, message: "New password should be different" } });
    expect(await updatePassword(form("nova-senha"))).toEqual({ error: "A nova senha precisa ser diferente da atual." });
    expect(deleteCookie).not.toHaveBeenCalled();
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it("falha ao encerrar as outras sessões → avisa, mas a senha já mudou", async () => {
    auth.signOut.mockResolvedValue({ error: { status: 500 } });
    expect(await updatePassword(form("nova-senha"))).toEqual({ message: expect.stringMatching(/saia nos outros aparelhos/) });
  });
});

describe("sendPasswordResetLink", () => {
  it("envia para o e-mail da sessão, com retorno para /redefinir-senha", async () => {
    expect(await sendPasswordResetLink()).toEqual({ message: expect.stringMatching(/Enviamos um link/) });
    const [email, options] = auth.resetPasswordForEmail.mock.calls[0];
    expect(email).toBe("ana@example.com");
    expect(new URL(options.redirectTo).searchParams.get("next")).toBe("/redefinir-senha");
  });

  it("sem sessão → erro, nada enviado", async () => {
    auth.getUser.mockResolvedValue({ data: { user: null } });
    expect(await sendPasswordResetLink()).toHaveProperty("error");
    expect(auth.resetPasswordForEmail).not.toHaveBeenCalled();
  });
});
