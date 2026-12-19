import { describe, it, expect } from "vitest";
import { AUTH_FALLBACK, authErrorLog, authErrorMessage } from "@/lib/auth/errors";

describe("authErrorMessage", () => {
  it.each([
    ["invalid_credentials", /E-mail ou senha incorretos/],
    ["email_not_confirmed", /Confirme seu e-mail/],
    ["user_already_exists", /já tem conta/],
    ["weak_password", /Senha fraca/],
    ["same_password", /diferente da atual/],
    ["over_email_send_rate_limit", /Aguarde/],
    ["otp_expired", /expirou/],
    ["bad_code_verifier", /outro navegador/],
  ])("%s → mensagem em pt-BR", (code, expected) => {
    expect(authErrorMessage({ code, status: 400, message: "Invalid login credentials" })).toMatch(expected);
  });

  it("nunca devolve a mensagem original (inglês, às vezes com dados)", () => {
    const raw = "Error sending recovery email to someone@example.com";
    expect(authErrorMessage({ status: 500, message: raw })).toBe(AUTH_FALLBACK);
    expect(authErrorMessage({ code: "unexpected_failure", message: raw })).not.toContain("example.com");
  });

  it("429 sem código → muitas tentativas", () => {
    expect(authErrorMessage({ status: 429 })).toMatch(/Muitas tentativas/);
  });

  it("sem resposta do Supabase (status 0: DNS, sem internet) → mensagem de conexão, não a padrão", () => {
    const err = { status: 0, message: "fetch failed" };
    expect(authErrorMessage(err, "Não foi possível enviar o e-mail agora.")).toBe(
      "Não foi possível conectar ao serviço de login. Verifique a conexão e tente de novo."
    );
  });

  it("aceita mensagem padrão do chamador", () => {
    expect(authErrorMessage({ status: 500 }, "Outra")).toBe("Outra");
    expect(authErrorMessage(null)).toBe(AUTH_FALLBACK);
  });

  it("log só com código e status", () => {
    expect(authErrorLog({ code: "x", status: 400, message: "a@b.com" })).toEqual({ code: "x", status: 400 });
  });
});
