import { getSupabase } from "./supabase";

const bucket = "club-profile-photos";
const path = (organizationId: string) => `${organizationId}/photo`;

export const clubPhotoTypes = ["image/png", "image/jpeg", "image/webp"];

export function validateClubPhoto(file: File) {
  return clubPhotoTypes.includes(file.type) && file.size > 0 && file.size <= 5 * 1024 * 1024;
}

export async function saveClubPhoto(organizationId: string, file: File | null) {
  const storage = getSupabase().storage.from(bucket);
  if (file && !validateClubPhoto(file)) throw new Error("Choose a PNG, JPG, or WebP up to 5 MB.");
  const { error } = file
    ? await storage.upload(path(organizationId), file, { upsert: true, contentType: file.type, cacheControl: "0" })
    : await storage.remove([path(organizationId)]);
  if (error) throw error;
}

export async function loadClubPhoto(organizationId: string) {
  const { data, error } = await getSupabase().storage.from(bucket).download(path(organizationId), {}, { cache: "no-store" });
  if (error) throw error;
  return data;
}
