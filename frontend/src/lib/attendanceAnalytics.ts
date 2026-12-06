import { getSupabase } from "./supabase";

export type AttendanceReport = {
  start: string;
  end_exclusive: string;
  timezone: string;
  events: { event_id: string; event_name: string; starts_at: string; attendees: number }[];
  monthly: {
    month: string;
    event_count: number;
    total_attendees: number;
    average_attendees: number | null;
    no_events: boolean;
  }[];
};

export type MemberAttendanceReport = {
  start: string;
  end_exclusive: string;
  timezone: string;
  eligible_events: number;
  attended_events: number;
  percentage: number | null;
  history: { event_id: string; event_name: string; starts_at: string }[];
};

async function requestAttendance(clubId: string, signal: AbortSignal, path: string) {
  const { data, error } = await getSupabase().auth.getSession();
  if (error || !data.session) throw new Error("Sign in again to view attendance.");
  const response = await fetch(`/api/analytics${path}`, {
    signal,
    cache: "no-store",
    headers: { Authorization: `Bearer ${data.session.access_token}`, "X-Org-Id": clubId },
  });
  const body = await response.json().catch(() => null);
  if (!response.ok || !body) {
    throw new Error(typeof body?.detail === "string" ? body.detail : "Couldn’t load attendance analytics.");
  }
  return body;
}

export async function getAttendanceReport(clubId: string, signal: AbortSignal): Promise<AttendanceReport> {
  const body = await requestAttendance(clubId, signal, "/attendance");
  if (!Array.isArray(body.events) || !Array.isArray(body.monthly)) throw new Error("Couldn’t load attendance analytics.");
  return body;
}

export async function getMemberAttendance(clubId: string, memberId: string, signal: AbortSignal): Promise<MemberAttendanceReport> {
  const body = await requestAttendance(clubId, signal, `/attendance/members/${encodeURIComponent(memberId)}`);
  if (!Array.isArray(body.history)) throw new Error("Couldn’t load member attendance.");
  return body;
}

export type EngagementStatus = "active" | "inactive" | "not_enough_data";
export type EngagementReport = {
  threshold: number | null;
  active: number | null;
  inactive: number | null;
  members: { member_id: string; name: string; eligible_events: number; attended_events: number; percentage: number | null; status: EngagementStatus }[];
};

export async function getEngagement(clubId: string, signal: AbortSignal): Promise<EngagementReport> {
  const body = await requestAttendance(clubId, signal, "/engagement");
  if (!Array.isArray(body.members)) throw new Error("Couldn’t load member engagement.");
  return body;
}
