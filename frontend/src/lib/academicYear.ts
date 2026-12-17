import { getSupabase } from "./supabase";

export function currentAcademicStartYear(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York", year: "numeric", month: "numeric",
  }).formatToParts(date);
  const year = Number(parts.find(part => part.type === "year")?.value);
  const month = Number(parts.find(part => part.type === "month")?.value);
  return month >= 8 ? year : year - 1;
}

export function academicYearLabel(startYear: number) {
  return `${startYear}–${startYear + 1}`;
}

export async function loadClubAcademicStartYear(clubId: string, signal: AbortSignal): Promise<number | null> {
  const { data, error } = await getSupabase().from("organizations")
    .select("academic_year_start").eq("organization_id", clubId).abortSignal(signal).single();
  if (error) throw error;
  return data.academic_year_start;
}
