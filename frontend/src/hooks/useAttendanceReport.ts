import { useState } from "react";
import type { AttendanceReport } from "../lib/attendanceAnalytics";
import { useDashboardData } from "./useDashboardData";

export type AttendanceState = { report: AttendanceReport } | { error: string };

export function useAttendanceReport(clubId: string) {
  const [attempt, setAttempt] = useState(0);
  const result = useDashboardData(clubId, "attendance", attempt);
  const attendance: AttendanceState | undefined = result && ("data" in result ? { report: result.data } : result);
  const latestMonth = attendance && "report" in attendance ? attendance.report.monthly.at(-1) : undefined;

  return { attendance, latestMonth, retryAttendance: () => setAttempt(value => value + 1) };
}
