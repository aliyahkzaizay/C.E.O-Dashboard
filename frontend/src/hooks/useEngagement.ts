import { useDashboardData } from "./useDashboardData";

export function useEngagement(clubId: string, revision = 0) {
  const result = useDashboardData(clubId, "engagement", revision);
  return result && ("data" in result ? { report: result.data, error: undefined } : { error: result.error, report: undefined });
}
