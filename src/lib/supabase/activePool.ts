import { cookies } from "next/headers";
import { ACTIVE_POOL_COOKIE } from "./queries/pools";

const ONE_YEAR = 60 * 60 * 24 * 365;

/** Saves the active pool. Server-only (Server Actions); getPool() re-validates it on read. */
export async function setActivePoolCookie(poolId: string) {
  (await cookies()).set(ACTIVE_POOL_COOKIE, poolId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: ONE_YEAR,
  });
}
