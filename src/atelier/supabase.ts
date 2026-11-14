import { createClient } from "@supabase/supabase-js";
import { IMAGE_BUCKET, SUPABASE_KEY, SUPABASE_URL } from "../../shared/config";

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

/** Sube una foto al almacén público de la tienda y devuelve su URL. */
export async function uploadImage(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error(`«${file.name}» no es una imagen.`);
  if (file.size > 6 * 1024 * 1024) throw new Error(`«${file.name}» pesa más de 6 MB.`);
  const extension = (file.name.split(".").pop() ?? "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
  const path = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${extension}`;
  const { error } = await supabase.storage.from(IMAGE_BUCKET).upload(path, file, { cacheControl: "31536000", contentType: file.type });
  if (error) throw new Error(`No se pudo subir «${file.name}»: ${error.message}`);
  return supabase.storage.from(IMAGE_BUCKET).getPublicUrl(path).data.publicUrl;
}

export async function uploadAll(files: File[]): Promise<string[]> {
  const urls: string[] = [];
  for (const file of files) urls.push(await uploadImage(file));
  return urls;
}
