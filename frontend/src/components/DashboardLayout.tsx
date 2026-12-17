import { useEffect, useState } from "react";
import type { ReactNode, Ref } from "react";
import Sidebar from "./Sidebar";
import type { ClubSelectorProps } from "./Sidebar";
import "./DashboardLayout.css";

type DashboardLayoutProps = {
  clubSelector: ClubSelectorProps;
  title: string;
  overview?: ReactNode;
  pageActionsRef?: Ref<HTMLDivElement>;
  showClock?: boolean;
  notifications: ReactNode;
  onSignOut: () => Promise<void>;
  isSigningOut: boolean;
  children: ReactNode;
};

/**
 * Shares the sidebar, clock, and account controls across dashboard pages.
 * @param props - Page title, account controls, and page content supplied as children.
 * @returns The shared layout surrounding the current page's content.
 */
export default function DashboardLayout({
  title, overview, pageActionsRef, showClock = true, notifications, onSignOut, isSigningOut, children, clubSelector,
}: DashboardLayoutProps) {
    const [now, setNow] = useState(() => new Date());

    /** Keeps the local clock current and clears its timer when leaving the page. */
    useEffect(() => {
      const timer = window.setInterval(() => setNow(new Date()), 1000);
      return () => window.clearInterval(timer);
    }, []);

    const day = now.toLocaleDateString("en-US", { weekday: "short" });
    const month = now.toLocaleDateString("en-US", { month: "short" });
    const time = now.toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }).replace(/\s/g, "");
    const dateLabel = `${day} ${month} ${now.getDate()} ${time}`;
  
  return (
    <main className="dashboard-page">
      <Sidebar {...clubSelector} onSignOut={onSignOut} isSigningOut={isSigningOut} />
      <div className="dashboard-content">
          <header className={overview ? "dashboard-home-header" : pageActionsRef ? "dashboard-page-action-header" : undefined}>
            <div className="dashboard-heading">
              <h1 id={pageActionsRef ? "events-page-title" : undefined} tabIndex={pageActionsRef ? -1 : undefined}>{title}</h1>
              {showClock && <time className="dashboard-clock" dateTime={now.toISOString()}>
                {dateLabel}
              </time>}
            </div>
            <div className="dashboard-header-actions">
              {overview}
              {pageActionsRef && <div ref={pageActionsRef} />}
              {notifications}
            </div>
          </header>
        <div className="dashboard-view" key={clubSelector.activeView}>
          {children}
        </div>
      </div>
    </main>
  );
}
