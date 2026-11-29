import { cache } from "react";
import { createClient } from "./server";

export interface CurrentUser {
  id: string;
  email: string | null;
}

/**
 * The signed-in user, for reads (once per request). getClaims() verifies the
 * token's signature: locally when the project uses asymmetric JWT signing keys,
 * otherwise through the Auth server, like getUser(). Server Actions and route
 * handlers keep getUser(), which also rejects sessions that were revoked.
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const supabase = await createClient();
  try {
    const { data } = await supabase.auth.getClaims();
    if (!data?.claims.sub) return null;
    return { id: data.claims.sub, email: data.claims.email ?? null };
  } catch {
    // getClaims() throws (instead of returning) some errors, e.g. a token that has just expired
    return null;
  }
});
