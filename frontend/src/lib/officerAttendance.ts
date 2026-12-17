import type { MemberInput } from "./members";
import { getSupabase } from "./supabase";

export type AttendanceAction =
  | { type: "mark"; id: string }
  | { type: "guest"; id: string; details: { name: string } }
  | { type: "new_member"; id: string; details: MemberInput }
  | { type: "undo"; id: string; details: { check_in_time: string } };

export async function manageOfficerAttendance(organizationId: string, eventId: string, action: AttendanceAction) {
  const { error } = await getSupabase().rpc("manage_officer_attendance", {
    p_organization_id: organizationId,
    p_event_id: eventId,
    p_action: action.type,
    p_id: action.id,
    p_details: "details" in action ? action.details : {},
  });
  if (!error) return;
  if (["42501", "22023", "23505"].includes(error.code)) throw new Error(error.message);
  throw new Error("Couldn’t confirm the attendance change. Check the list or retry.");
}
