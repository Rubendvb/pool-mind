"use client";
import { createClient } from "@/lib/supabase/client";
import { MAX_PHOTO_BYTES, PHOTO_BUCKET, photoExtension } from "@/lib/photos";

const MAX_DIMENSION = 1600;
const JPEG_QUALITY = 0.8;

/**
 * Downscales a photo to at most 1600 px and re-encodes as JPEG (phone photos are
 * often 4–8 MB). Falls back to the original file when the browser can't decode it
 * (e.g. HEIC outside Safari).
 */
async function compress(file: File): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_DIMENSION / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY));
    return blob && blob.size < file.size ? blob : file;
  } catch {
    return file;
  }
}

export type UploadResult = { path: string } | { error: string };

/** Uploads a measurement photo to the user's own folder and returns its storage path. */
export async function uploadMeasurementPhoto(file: File): Promise<UploadResult> {
  if (!file.type.startsWith("image/")) return { error: "Escolha um arquivo de imagem." };

  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Sessão expirada. Entre novamente." };

  const blob = await compress(file);
  if (blob.size > MAX_PHOTO_BYTES) return { error: "A foto passa de 5 MB. Escolha uma imagem menor." };

  const type = blob.type || file.type;
  const path = `${user.id}/${crypto.randomUUID()}.${photoExtension(type)}`;
  const { error } = await supabase.storage.from(PHOTO_BUCKET).upload(path, blob, {
    contentType: type,
    upsert: false,
  });
  if (error) return { error: `Não foi possível enviar a foto: ${error.message}` };
  return { path };
}

/** Best-effort cleanup when the measurement couldn't be saved after the upload. */
export async function removeMeasurementPhoto(path: string): Promise<void> {
  await createClient().storage.from(PHOTO_BUCKET).remove([path]);
}
