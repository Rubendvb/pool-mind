import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createRecoveryToken, hasRecoveryGrant } from "@/lib/auth/recovery";

const NOW = 1_800_000_000_000;

beforeEach(() => vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-role-test"));
afterEach(() => vi.unstubAllEnvs());

describe("prova de link de recuperação", () => {
  it("emitida para o usuário vale para ele por 30 minutos", () => {
    const token = createRecoveryToken("u1", NOW)!;
    expect(token.startsWith("u1.")).toBe(true);
    expect(hasRecoveryGrant(token, "u1", NOW)).toBe(true);
    expect(hasRecoveryGrant(token, "u1", NOW + 29 * 60_000)).toBe(true);
  });

  it("vencida → recusada", () => {
    const token = createRecoveryToken("u1", NOW)!;
    expect(hasRecoveryGrant(token, "u1", NOW + 30 * 60_000)).toBe(false);
  });

  it("só o id do usuário (o que qualquer sessão conhece) → recusado", () => {
    expect(hasRecoveryGrant("u1", "u1", NOW)).toBe(false);
  });

  it("assinatura, id ou prazo alterados → recusados", () => {
    const token = createRecoveryToken("u1", NOW)!;
    const [id, exp, sig] = token.split(".");
    // A middle character: all 6 bits are data (the last one carries padding bits)
    const flipped = sig.slice(0, 10) + (sig[10] === "A" ? "B" : "A") + sig.slice(11);
    expect(hasRecoveryGrant(`${id}.${exp}.${flipped}`, "u1", NOW)).toBe(false);
    expect(hasRecoveryGrant(`u2.${exp}.${sig}`, "u2", NOW)).toBe(false);
    expect(hasRecoveryGrant(`${id}.${Number(exp) + 3_600_000}.${sig}`, "u1", NOW)).toBe(false);
  });

  it("de outra conta → recusada", () => {
    expect(hasRecoveryGrant(createRecoveryToken("u2", NOW)!, "u1", NOW)).toBe(false);
  });

  it("valores malformados → recusados", () => {
    for (const v of [undefined, "", "a.b", "u1.abc.sig", "u1.1.2.3", "u1.-5.x"]) expect(hasRecoveryGrant(v, "u1", NOW)).toBe(false);
  });

  it("assinada com outra chave → recusada", () => {
    const token = createRecoveryToken("u1", NOW)!;
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "outra-chave");
    expect(hasRecoveryGrant(token, "u1", NOW)).toBe(false);
  });

  it("AUTH_RECOVERY_SECRET tem prioridade sobre a chave de serviço", () => {
    vi.stubEnv("AUTH_RECOVERY_SECRET", "dedicada");
    const token = createRecoveryToken("u1", NOW)!;
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "trocada");
    expect(hasRecoveryGrant(token, "u1", NOW)).toBe(true);
  });

  it("sem nenhuma chave no servidor: nada é emitido nem aceito (falha fechada)", () => {
    const token = createRecoveryToken("u1", NOW)!;
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    vi.stubEnv("AUTH_RECOVERY_SECRET", "");
    expect(createRecoveryToken("u1", NOW)).toBeNull();
    expect(hasRecoveryGrant(token, "u1", NOW)).toBe(false);
  });
});
