// Supabase Auth errors shown to the user in pt-BR. The raw message (English,
// sometimes with internal detail) is never returned: callers log the code.

interface AuthErrorLike {
  code?: string;
  status?: number;
  message?: string;
}

const LINK_EXPIRED = "O link expirou, já foi usado ou foi aberto em outro navegador. Peça um novo.";
const TOO_MANY = "Muitas tentativas. Aguarde alguns minutos e tente de novo.";
const UNREACHABLE = "Não foi possível conectar ao serviço de login. Verifique a conexão e tente de novo.";

const MESSAGES: Record<string, string> = {
  invalid_credentials: "E-mail ou senha incorretos.",
  email_not_confirmed: "Confirme seu e-mail antes de entrar. Procure a mensagem na caixa de entrada (e no spam).",
  user_already_exists: "Este e-mail já tem conta. Entre ou use “Esqueci minha senha”.",
  weak_password: "Senha fraca. Use uma senha mais longa, que não seja fácil de adivinhar.",
  same_password: "A nova senha precisa ser diferente da atual.",
  over_email_send_rate_limit: "Muitos e-mails enviados. Aguarde alguns minutos e tente de novo.",
  over_request_rate_limit: TOO_MANY,
  email_address_invalid: "E-mail inválido.",
  email_address_not_authorized: "Não foi possível enviar e-mail para este endereço.",
  signup_disabled: "Novos cadastros estão desativados.",
  otp_expired: LINK_EXPIRED,
  flow_state_expired: LINK_EXPIRED,
  flow_state_not_found: LINK_EXPIRED,
  bad_code_verifier: LINK_EXPIRED,
  session_not_found: "Sessão expirada. Entre de novo.",
  reauthentication_needed: "Por segurança, entre de novo antes de trocar a senha.",
  validation_failed: "Dados inválidos. Confira e tente de novo.",
};

export const AUTH_FALLBACK = "Não foi possível concluir agora. Tente de novo em instantes.";

export function authErrorMessage(error: AuthErrorLike | null | undefined, fallback = AUTH_FALLBACK): string {
  if (!error) return fallback;
  if (error.code && MESSAGES[error.code]) return MESSAGES[error.code];
  if (error.status === 429) return TOO_MANY;
  // supabase-js answers status 0 when the request never reached Supabase (DNS, offline)
  if (error.status === 0) return UNREACHABLE;
  return fallback;
}

/** What may go to the logs: never the message (it can carry the e-mail) */
export function authErrorLog(error: AuthErrorLike) {
  return { code: error.code ?? null, status: error.status ?? null };
}
