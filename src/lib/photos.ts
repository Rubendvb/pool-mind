// ─── Measurement photos (Supabase Storage) ─────────────────────────────────
// Files live in the private "measurement-photos" bucket under "<userId>/<uuid>.<ext>".
// Storage RLS (migration 013) only lets a user read/write their own folder;
// measurements.image_url stores the object path, never a public URL.

export const PHOTO_BUCKET = "measurement-photos";
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024; // matches bucket file_size_limit
export const PHOTO_URL_TTL_SECONDS = 60 * 60;

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const PATH_RE = new RegExp(`^(${UUID})/${UUID}\\.(jpg|jpeg|png|webp|heic|heif)$`, "i");

/** True when `path` is a well-formed photo path inside `userId`'s folder. */
export function isOwnPhotoPath(path: string, userId: string): boolean {
  const match = PATH_RE.exec(path);
  return !!match && match[1].toLowerCase() === userId.toLowerCase();
}

export function photoExtension(type: string): string {
  switch (type) {
    case "image/png":
      return "png";
    case "image/webp":
      return "webp";
    case "image/heic":
      return "heic";
    case "image/heif":
      return "heif";
    default:
      return "jpg";
  }
}
