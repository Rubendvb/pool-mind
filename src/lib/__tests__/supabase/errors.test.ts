import { describe, it, expect, vi, beforeEach } from "vitest";

const log = vi.fn();
vi.mock("@/lib/logger", () => ({ log: (e: unknown) => log(e) }));

const { DB_FALLBACK, dbErrorMessage } = await import("@/lib/supabase/errors");

beforeEach(() => log.mockReset());

describe("dbErrorMessage", () => {
  it("mensagem das nossas funções SQL (P0001) passa intacta e não vai para o log", () => {
    expect(dbErrorMessage({ code: "P0001", message: "Estoque insuficiente: disponível 2, necessário 3" })).toBe(
      "Estoque insuficiente: disponível 2, necessário 3"
    );
    expect(log).not.toHaveBeenCalled();
  });

  it.each([
    ["23505", 'duplicate key value violates unique constraint "pools_pkey"', /Já existe/],
    ["23503", 'insert or update on table "tasks" violates foreign key constraint', /não existe mais/],
    ["23514", 'new row for relation "measurements" violates check constraint "measurements_ph_check"', /fora do permitido/],
    ["42501", 'new row violates row-level security policy for table "pools"', /permissão/],
    ["PGRST116", "JSON object requested, multiple (or no) rows returned", /não encontrado/],
    ["PGRST301", "JWT expired", /Sessão expirada/],
  ])("%s → pt-BR, sem nomes internos", (code, message, expected) => {
    const shown = dbErrorMessage({ code, message });
    expect(shown).toMatch(expected);
    expect(shown).not.toMatch(/constraint|relation|policy|JWT|pkey/);
    expect(log).toHaveBeenCalledWith(expect.objectContaining({ action: "db.error", code, error: message }));
  });

  it("falha de rede (sem código) → mensagem de conexão", () => {
    expect(dbErrorMessage({ code: "", message: "TypeError: fetch failed" })).toMatch(/conexão/);
  });

  it("código desconhecido → mensagem padrão ou a do chamador", () => {
    expect(dbErrorMessage({ code: "XX000", message: "internal" })).toBe(DB_FALLBACK);
    expect(dbErrorMessage({ code: "XX000", message: "internal" }, "Erro ao criar a piscina")).toBe("Erro ao criar a piscina");
    expect(dbErrorMessage(null, "Sem dados")).toBe("Sem dados");
  });
});
