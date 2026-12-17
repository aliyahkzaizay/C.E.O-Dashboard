import { useEffect, useState } from "react";

export type DashboardView = "home" | "members" | "events" | "finance" | "settings" | "create" | "join";
const views: DashboardView[] = ["home", "members", "events", "finance", "settings", "create", "join"];

/** Read only supported pages. A club ID is a selection, never permission to access it. */
function readNavigation(): { view: DashboardView; clubId: string | null; checkInEventId: string | null } {
  const params = new URLSearchParams(window.location.search);
  const candidate = params.get("view") as DashboardView | null;
  const view = candidate && views.includes(candidate) ? candidate : "home";
  return {
    view,
    clubId: params.get("club") || null,
    checkInEventId: view === "events" ? params.get("checkIn") || null : null,
  };
}

/** Preserve navigation in the URL while leaving invitation/auth fragments untouched. */
export function useDashboardNavigation() {
  const [navigation, setNavigation] = useState(readNavigation);
  useEffect(() => {
    const restore = () => setNavigation(readNavigation());
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);

  function navigate(view: DashboardView, clubId: string | null, checkInEventId: string | null = null, historyState: object | null = null) {
    const url = new URL(window.location.href);
    url.searchParams.set("view", view);
    if (clubId) url.searchParams.set("club", clubId);
    else url.searchParams.delete("club");
    if (view === "events" && checkInEventId) url.searchParams.set("checkIn", checkInEventId);
    else url.searchParams.delete("checkIn");
    url.searchParams.delete("tab");
    if (url.href !== window.location.href) window.history.pushState(historyState, "", url);
    setNavigation({ view, clubId, checkInEventId });
  }
  return { ...navigation, navigate };
}
