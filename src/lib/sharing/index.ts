// Pool sharing (Fase 12): pure helpers. The database is the authority on
// access (pool_access() in migration 017); these only shape what the UI shows
// and validate inputs before calling it.

/** Access of the current user to a pool, highest first */
export type PoolAccess = "manage" | "write" | "read";
/** What an invitation grants */
export type SharePermission = "read" | "write";

export const SHARE_PERMISSIONS = ["read", "write"] as const satisfies readonly SharePermission[];

const RANK: Record<PoolAccess, number> = { read: 1, write: 2, manage: 3 };

/** True when `access` is at least `needed` (null = no access) */
export function hasAccess(access: PoolAccess | null | undefined, needed: PoolAccess): boolean {
  return access != null && RANK[access] >= RANK[needed];
}

export const canWrite = (access: PoolAccess | null | undefined) => hasAccess(access, "write");
export const canManage = (access: PoolAccess | null | undefined) => hasAccess(access, "manage");

export const ACCESS_LABEL: Record<PoolAccess, string> = {
  manage: "Administra",
  write: "Pode editar",
  read: "Só leitura",
};

export const PERMISSION_LABEL: Record<SharePermission, string> = {
  write: "Pode editar",
  read: "Só leitura",
};

export const PERMISSION_HINT: Record<SharePermission, string> = {
  write: "Registra medições, planos, aplicações e equipamentos. Não altera nem exclui a piscina.",
  read: "Vê medições, planos e equipamentos, sem alterar nada.",
};

/** Error shown when an action needs more access than the user has */
export function accessError(access: PoolAccess | null | undefined, needed: PoolAccess): string | null {
  if (hasAccess(access, needed)) return null;
  if (access == null) return "Piscina não encontrada";
  if (needed === "manage") return "Só quem administra a piscina pode fazer isso.";
  return "Você tem acesso só de leitura a esta piscina.";
}

/** Tokens are 64 hex chars (two v4 UUIDs without dashes, generated in the database) */
const TOKEN_RE = /^[0-9a-f]{64}$/;

export function isInviteToken(value: unknown): value is string {
  return typeof value === "string" && TOKEN_RE.test(value);
}

/** Invitation link. `origin` without a trailing slash, e.g. https://app.example */
export function inviteUrl(origin: string, token: string): string {
  return `${origin.replace(/\/+$/, "")}/convite/${token}`;
}

/** wa.me link with the invitation message (no phone: the user picks the contact) */
export function whatsappInviteUrl(poolName: string, url: string): string {
  const text = `Você foi convidado(a) para acompanhar a piscina "${poolName}" no Pool Mind: ${url}`;
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

/**
 * Where to go after login: only same-origin paths ("/x"), never "//host",
 * "/\\host" or absolute URLs (open redirect). Anything else → "/".
 */
export function safeNextPath(next: unknown): string {
  if (typeof next !== "string" || next.length === 0 || next.length > 512) return "/";
  if (!next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return "/";
  if (/[\u0000-\u001f]/.test(next)) return "/";
  return next;
}
