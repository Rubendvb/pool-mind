import { createHmac, timingSafeEqual } from "node:crypto";

// Password recovery: links in the e-mails and the proof that a session came
// from a recovery link. Only that proof allows setting a new password without
// the current one; a bare session (e.g. an unlocked phone) has to ask for the
// e-mail link first. Server only (node:crypto).

export const RESET_PATH = "/redefinir-senha";

/** httpOnly cookie set by /auth/callback after a recovery link: "<userId>.<expiry ms>.<signature>" */
export const RECOVERY_COOKIE = "pm_recovery";
export const RECOVERY_MAX_AGE_SECONDS = 30 * 60;

export const recoveryCookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  // Sent only to the page (and its Server Action), nowhere else
  path: RESET_PATH,
  maxAge: RECOVERY_MAX_AGE_SECONDS,
};

/**
 * Base address of the e-mail links: NEXT_PUBLIC_SITE_URL, else the production domain
 * Vercel provides (VERCEL_PROJECT_PRODUCTION_URL, without protocol), else local dev.
 * Never the request's Host header: a forged one would point the e-mail elsewhere.
 */
export function siteUrl(): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (configured) return configured;
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (vercel) return `https://${vercel}`;
  return "http://localhost:3000";
}

/** Where the e-mail links land (sign-up confirmation and password recovery) */
export function authCallbackUrl(next: string): string {
  const callback = new URL("/auth/callback", siteUrl());
  if (next !== "/") callback.searchParams.set("next", next);
  return callback.toString();
}

/**
 * Signing key: AUTH_RECOVERY_SECRET, or derived from the service-role key (already
 * a server-only secret; the label keeps this key separate from any other use).
 * Without either, no proof is issued or accepted: the password cannot be changed here.
 */
function signingKey(): Buffer | null {
  const secret = process.env.AUTH_RECOVERY_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) return null;
  return createHmac("sha256", secret).update("pm_recovery:v1").digest();
}

function sign(key: Buffer, payload: string): Buffer {
  return createHmac("sha256", key).update(payload).digest();
}

/** Cookie value for a user who just opened a recovery link (null = no signing key) */
export function createRecoveryToken(userId: string, now = Date.now()): string | null {
  const key = signingKey();
  if (!key) return null;
  const payload = `${userId}.${now + RECOVERY_MAX_AGE_SECONDS * 1000}`;
  return `${payload}.${sign(key, payload).toString("base64url")}`;
}

/**
 * The cookie was issued by this server, for this user, less than 30 minutes ago.
 * A bare user id (known to anyone holding the session) or an edited value fails.
 */
export function hasRecoveryGrant(cookieValue: string | undefined, userId: string, now = Date.now()): boolean {
  const key = signingKey();
  if (!key || !cookieValue) return false;
  const parts = cookieValue.split(".");
  if (parts.length !== 3) return false;
  const [id, expiry, signature] = parts;
  const expiresAt = Number(expiry);
  if (id !== userId || !/^\d+$/.test(expiry) || !(expiresAt > now)) return false;
  const expected = sign(key, `${id}.${expiry}`);
  const given = Buffer.from(signature, "base64url");
  return given.length === expected.length && timingSafeEqual(given, expected);
}
