import { log } from "@/lib/logger";

// Database errors shown to the user. The raw Postgres/PostgREST message is in
// English and can name tables, columns, constraints or policies: it goes to the
// logs, never to the screen.

interface DbErrorLike {
  code?: string;
  message?: string;
}

export const DB_FALLBACK = "Não foi possível concluir. Tente de novo.";

const BY_CODE: Record<string, string> = {
  "23505": "Já existe um registro com esses dados.",
  "23503": "Um registro ligado a este não existe mais ou ainda está em uso.",
  "23514": "Algum valor está fora do permitido. Confira os dados.",
  "23502": "Preencha os campos obrigatórios.",
  "22P02": "Dados em formato inválido.",
  "22003": "Número fora do limite permitido.",
  "22001": "Texto longo demais.",
  "42501": "Você não tem permissão para esta ação.",
  PGRST116: "Registro não encontrado ou sem permissão.",
  PGRST301: "Sessão expirada. Entre de novo.",
  PGRST303: "Sessão expirada. Entre de novo.",
};

/**
 * Message for the user, in pt-BR. Errors raised by the app's own database
 * functions (RAISE EXCEPTION, SQLSTATE P0001) are written for the user and pass
 * through; every other error is mapped and its raw text is logged (without
 * `details`, which can carry the values of the row).
 */
export function dbErrorMessage(error: DbErrorLike | null | undefined, fallback = DB_FALLBACK): string {
  if (!error) return fallback;
  if (error.code === "P0001" && error.message) return error.message;
  log({ level: "warn", action: "db.error", code: error.code || null, error: error.message ?? null });
  if (error.code && BY_CODE[error.code]) return BY_CODE[error.code];
  if (!error.code && /fetch failed|network|ECONNRESET|ETIMEDOUT|ENOTFOUND/i.test(error.message ?? "")) {
    return "Falha de conexão com o servidor. Tente de novo.";
  }
  return fallback;
}
