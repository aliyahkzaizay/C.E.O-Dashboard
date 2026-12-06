import { useEffect, useState } from "react";
import { getAttendanceReport, type AttendanceReport } from "../lib/attendanceAnalytics";

export type AttendanceState = { report: AttendanceReport } | { error: string };

export function useAttendanceReport(clubId: string) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; state: AttendanceState }>();
  const key = `${clubId}:${attempt}`;
  const attendance = result?.key === key ? result.state : undefined;
  const latestMonth = attendance && "report" in attendance ? attendance.report.monthly.at(-1) : undefined;

  useEffect(() => {
    const controller = new AbortController();
    void getAttendanceReport(clubId, controller.signal).then(report => {
      if (!controller.signal.aborted) setResult({ key, state: { report } });
    }).catch(error => {
      if (!controller.signal.aborted) setResult({
        key, state: { error: error instanceof Error ? error.message : "Couldn’t load attendance." },
      });
    });
    return () => controller.abort();
  }, [clubId, key]);

  return { attendance, latestMonth, retryAttendance: () => setAttempt(value => value + 1) };
}
