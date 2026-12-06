import { useEffect, useState } from "react";
import { getEngagement, type EngagementReport } from "../lib/attendanceAnalytics";

export function useEngagement(clubId: string, revision = 0) {
  const [result, setResult] = useState<{ key: string; report?: EngagementReport; error?: string }>();
  const key = `${clubId}:${revision}`;
  useEffect(() => {
    const controller = new AbortController();
    void getEngagement(clubId, controller.signal).then(report => {
      if (!controller.signal.aborted) setResult({ key, report });
    }).catch(error => {
      if (!controller.signal.aborted) setResult({
        key, error: error instanceof Error ? error.message : "Couldn’t load member engagement.",
      });
    });
    return () => controller.abort();
  }, [clubId, key]);
  return result?.key === key ? result : undefined;
}
