import { getSupabase } from "./supabase";

export type Attendee = {
  attendance_id: string;
  guest_name: string | null;
  check_in_method: "public" | "officer";
  check_in_time: string;
  member: { name: string } | null;
};

export const ATTENDANCE_REFRESH_INTERVAL = 15000;

/** Read confirmed attendance through the signed-in officer's database policy. */
export async function loadEventAttendance(
  organizationId: string,
  eventId: string,
  { offset, limit, latestFirst = false, signal }: {
    offset: number;
    limit: number;
    latestFirst?: boolean;
    signal: AbortSignal;
  },
) {
  const { data, count, error } = await getSupabase().from("attendance")
    .select("attendance_id, check_in_time, guest_name, check_in_method, member:members!attendance_member_same_club(name)", { count: "exact" })
    .eq("organization_id", organizationId)
    .eq("event_id", eventId)
    .is("voided_at", null)
    .order("check_in_time", { ascending: !latestFirst })
    .order("attendance_id")
    .range(offset, offset + limit - 1)
    .abortSignal(signal)
    .returns<Attendee[]>();
  if (error || data === null || count === null) throw new Error("Attendance unavailable");
  return { rows: data, count };
}
