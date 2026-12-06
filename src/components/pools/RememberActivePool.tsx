"use client";
import { useEffect } from "react";
import { rememberActivePool } from "@/app/(app)/piscinas/actions";

/**
 * Rendered only when the device has no valid active-pool cookie: saves the pool the
 * server chose, once, so later pages load its data without an extra round trip.
 */
export function RememberActivePool({ poolId }: { poolId: string }) {
  useEffect(() => {
    rememberActivePool(poolId).catch(() => {});
  }, [poolId]);
  return null;
}
