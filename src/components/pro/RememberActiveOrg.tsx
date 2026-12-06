"use client";
import { useEffect } from "react";
import { rememberActiveOrg } from "@/app/(app)/pro/actions";

/**
 * Rendered only when the device has no valid active-company cookie: saves the company
 * the server chose, once, so later /pro pages load its data without an extra round trip.
 */
export function RememberActiveOrg({ orgId }: { orgId: string }) {
  useEffect(() => {
    rememberActiveOrg(orgId).catch(() => {});
  }, [orgId]);
  return null;
}
