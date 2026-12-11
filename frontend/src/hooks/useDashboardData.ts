import { createContext, useContext, useEffect, useState } from "react";
import { getAttendanceReport, getEngagement } from "../lib/attendanceAnalytics";
import { listEvents } from "../lib/events";
import { loadFinanceLedger, summarizeFinance } from "../lib/finance";
import { listMembers } from "../lib/members";

const MAX_AGE_MS = 30_000;
const MAX_ENTRIES = 48;

const loaders = {
  attendance: getAttendanceReport,
  engagement: getEngagement,
  events: async (clubId: string, signal: AbortSignal) => (await listEvents(clubId, 0, signal, false, 5)).items,
  upcoming: async (clubId: string, signal: AbortSignal) => (await listEvents(clubId, 0, signal, false, 3, true)).items,
  finance: async (clubId: string, signal: AbortSignal) => {
    const { settings, transactions } = await loadFinanceLedger(clubId, signal);
    return summarizeFinance(settings, transactions);
  },
  memberCount: async (clubId: string, signal: AbortSignal) => (await listMembers(clubId, 0, signal, "", 1)).total,
};

type Resource = keyof typeof loaders;
type Data<K extends Resource> = Awaited<ReturnType<(typeof loaders)[K]>>;
type Result<T> = { data: T } | { error: string };
type Cache = Map<string, { data: Data<Resource>; expiresAt: number }>;

export const DashboardDataContext = createContext<Cache | null>(null);

function cacheKey(clubId: string, resource: Resource) {
  return `${clubId}:${resource}`;
}

function useDashboardCache() {
  const cache = useContext(DashboardDataContext);
  if (!cache) throw new Error("Dashboard data must be loaded inside the signed-in dashboard.");
  return cache;
}

export function useInvalidateDashboardData(clubId: string) {
  const cache = useDashboardCache();
  return (...resources: Resource[]) => {
    for (const resource of resources) cache.delete(cacheKey(clubId, resource));
  };
}

export function useDashboardData<K extends Resource>(clubId: string, resource: K, revision = 0) {
  const cache = useDashboardCache();
  const storageKey = cacheKey(clubId, resource);
  const requestKey = `${storageKey}:${revision}`;
  const [result, setResult] = useState<{ key: string; state: Result<Data<K>> } | undefined>(() => {
    const saved = cache.get(storageKey);
    return saved && saved.expiresAt > Date.now()
      ? { key: requestKey, state: { data: saved.data as Data<K> } }
      : undefined;
  });

  useEffect(() => {
    const controller = new AbortController();
    // Revalidate on every visit, even when a recent value can be shown immediately.
    void loaders[resource](clubId, controller.signal).then(data => {
      if (controller.signal.aborted) return;
      const now = Date.now();
      for (const [key, entry] of cache) {
        if (entry.expiresAt <= now) cache.delete(key);
      }
      cache.delete(storageKey);
      cache.set(storageKey, { data, expiresAt: now + MAX_AGE_MS });
      if (cache.size > MAX_ENTRIES) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined) cache.delete(oldest);
      }
      setResult({ key: requestKey, state: { data: data as Data<K> } });
    }).catch(error => {
      if (controller.signal.aborted) return;
      cache.delete(storageKey);
      setResult({
        key: requestKey, state: { error: error instanceof Error ? error.message : "Couldn’t load dashboard data." },
      });
    });
    return () => controller.abort();
  }, [cache, clubId, requestKey, resource, storageKey]);

  return result?.key === requestKey ? result.state : undefined;
}
