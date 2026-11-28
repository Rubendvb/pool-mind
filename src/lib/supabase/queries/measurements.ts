import { cache } from "react";
import { createClient } from "../server";
import { PHOTO_BUCKET, PHOTO_URL_TTL_SECONDS } from "@/lib/photos";

export const getMeasurements = cache(async (poolId: string, limit = 10) => {
  const supabase = await createClient();
  const { data } = await supabase
    .from("measurements")
    .select("*")
    .eq("pool_id", poolId)
    .is("deleted_at", null)
    .order("measured_at", { ascending: false })
    .limit(limit);
  return data ?? [];
});

/**
 * Short-lived signed URLs for measurement photos (private bucket).
 * Returns a map path → URL; paths that fail to sign are omitted.
 */
export async function getPhotoUrls(paths: string[]): Promise<Record<string, string>> {
  if (paths.length === 0) return {};
  const supabase = await createClient();
  const { data } = await supabase.storage.from(PHOTO_BUCKET).createSignedUrls(paths, PHOTO_URL_TTL_SECONDS);
  const urls: Record<string, string> = {};
  for (const item of data ?? []) {
    if (item.path && item.signedUrl && !item.error) urls[item.path] = item.signedUrl;
  }
  return urls;
}
