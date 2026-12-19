import { NextResponse } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { safeNextPath } from "@/lib/sharing";
import { authErrorLog } from "@/lib/auth/errors";
import { createRecoveryToken, RECOVERY_COOKIE, RESET_PATH, recoveryCookieOptions } from "@/lib/auth/recovery";
import { log } from "@/lib/logger";

/** E-mail link types accepted with token_hash (custom e-mail templates) */
const OTP_TYPES = new Set<string>(["signup", "recovery", "email", "email_change", "invite", "magiclink"]);

/**
 * Landing of the e-mail links (sign-up confirmation, password recovery, invitations).
 * - `code`: default flow (PKCE). Works only in the browser that asked for the link.
 * - `token_hash` + `type`: e-mail template that points here; works in any browser.
 * A failed link goes to the login page with a message, never silently to the app.
 */
export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const next = safeNextPath(searchParams.get("next"));
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type");

  const fail = () => {
    const login = new URL("/login", origin);
    if (next.startsWith(RESET_PATH)) {
      login.searchParams.set("erro", "link_senha");
    } else {
      login.searchParams.set("erro", "link");
      if (next !== "/") login.searchParams.set("next", next);
    }
    return NextResponse.redirect(login);
  };

  // Supabase sends the user back with ?error=… when the link is invalid or expired
  if (searchParams.has("error") || searchParams.has("error_code")) {
    log({ level: "warn", action: "auth.callback", code: searchParams.get("error_code") });
    return fail();
  }

  let userId: string | undefined;
  if (code || tokenHash) {
    const supabase = await createClient();
    let result: { data: { user: { id: string } | null }; error: { code?: string; status?: number } | null };
    if (code) {
      result = await supabase.auth.exchangeCodeForSession(code);
    } else if (type && OTP_TYPES.has(type)) {
      result = await supabase.auth.verifyOtp({ type: type as EmailOtpType, token_hash: tokenHash! });
    } else {
      result = { data: { user: null }, error: { code: "invalid_link_type" } };
    }
    if (result.error) {
      log({ level: "warn", action: "auth.callback", ...authErrorLog(result.error) });
      return fail();
    }
    userId = result.data.user?.id;
  }

  // e.g. an invitation link opened before the account existed
  const response = NextResponse.redirect(`${origin}${next}`);
  // Signed proof that this session came from an e-mail link, required to set a new
  // password without the current one (only when a link was actually exchanged)
  if (userId && next.startsWith(RESET_PATH)) {
    const token = createRecoveryToken(userId);
    if (token) response.cookies.set(RECOVERY_COOKIE, token, recoveryCookieOptions);
    else log({ level: "error", action: "auth.callback.recoveryKey", userId });
  }
  return response;
}
