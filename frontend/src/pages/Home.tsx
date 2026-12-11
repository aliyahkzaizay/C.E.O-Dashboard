import { useDashboardData } from "../hooks/useDashboardData";
import { useEventClock } from "../hooks/useEventClock";
import { useState } from "react";
import { useEngagement } from "../hooks/useEngagement";
import type { Club } from "../hooks/useClubs";
import { eventDateStatus, type CeoEvent } from "../lib/events";
import { money } from "../lib/finance";
import { useAttendanceReport, type AttendanceState } from "../hooks/useAttendanceReport";
import "./Home.css";

type Props = { club: Club; onMembers: () => void; onFinance: () => void; onEvents: () => void; onEditEvent: (event: CeoEvent) => void };

function MetricIcon({ kind }: { kind: "members" | "calendar" | "active" | "inactive" }) {
  return <span className={`home-dot ${kind}`} aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    {kind === "members" ? <><circle cx="9" cy="8" r="3" /><path d="M3 20v-2a6 6 0 0 1 12 0v2M16 5a3 3 0 0 1 0 6m3 9v-2a6 6 0 0 0-2-4" /></> : kind === "calendar" ? <><rect x="4" y="5" width="16" height="16" rx="2" /><path d="M8 3v4m8-4v4M4 11h16m-11 5 2 2 4-4" /></> : <><circle cx="12" cy="12" r="9" />{kind === "active" ? <path d="m8 12 3 3 5-6" /> : <path d="M9 9v6m6-6v6" />}</>}
  </svg></span>;
}

/** Load each event panel independently and discard responses after club changes. */
function HomeEvents({ clubId, upcoming, onEvents, onEditEvent }: { clubId: string; upcoming: boolean; onEvents: () => void; onEditEvent: (event: CeoEvent) => void }) {
  const [attempt, setAttempt] = useState(0);
  const result = useDashboardData(clubId, upcoming ? "upcoming" : "events", attempt);
  const items = result && "data" in result ? result.data : undefined;
  const now = useEventClock();
  return <section className={`home-card ${upcoming ? "home-upcoming" : "home-events"}`}>
    <div className="home-panel-heading"><h2>{upcoming ? "Upcoming Events" : "Club Events"}</h2>
      <button className="home-events-link" type="button" onClick={onEvents}>View all events <span aria-hidden="true">↗</span></button></div>
    {!result ? <div className="home-empty" role="status">Loading events…</div>
      : "error" in result ? <div className="home-empty"><p role="alert">{result.error}</p><button className="home-events-link" type="button" onClick={() => setAttempt(n => n + 1)}>Retry events</button></div>
      : !items?.length ? <div className="home-empty"><h3>{upcoming ? "No upcoming events" : "No events yet"}</h3><p>{upcoming ? "Your next scheduled events will appear here." : "Create your first event on the Events page."}</p></div>
      : <ul className="home-event-list">{items.map(event => {
        const status = eventDateStatus(event, now);
        const date = new Date(event.starts_at);
        return <li key={event.event_id}>
          <div className="home-event-date" aria-hidden="true"><span>{date.toLocaleDateString(undefined, { month: "short" })}</span><strong>{date.getDate()}</strong></div>
          <div className="home-event-info"><h3>{event.event_name}</h3>
            <div className="home-event-metadata">
              <time dateTime={event.starts_at}>
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
                {date.toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" })}
              </time>
              {event.location && (
                <span>
                  <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M19 10c0 5-7 11-7 11s-7-6-7-11a7 7 0 1 1 14 0Z" /><circle cx="12" cy="10" r="2.5" /></svg>
                  {event.location}
                </span>
              )}
            </div>
            {event.event_type && <p>{event.event_type}</p>}</div>
          {!upcoming && <span className={`home-event-status ${status.toLowerCase()}`}>{status}</span>}
          <button className="home-edit-event" type="button" title={`Edit ${event.event_name}`} aria-label={`Edit ${event.event_name}`} onClick={() => onEditEvent(event)}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m16 3 5 5-12 12-6 1 1-6L16 3Z" /><path d="m13 6 5 5" /></svg>
          </button>
        </li>;
      })}</ul>}
  </section>;
}

function HomeFinance({ clubId, onFinance }: { clubId: string; onFinance: () => void }) {
  const [attempt, setAttempt] = useState(0);
  const result = useDashboardData(clubId, "finance", attempt);
  const summary = result && "data" in result ? result.data : undefined;
  const error = result && "error" in result ? result.error : undefined;
  return (
    <section className="home-card home-finance">
      <div className="home-panel-heading">
        <h2>Finance Summary</h2>
        <button className="home-events-link" type="button" onClick={onFinance}>
          View Finance <span aria-hidden="true">↗</span>
        </button>
      </div>
      {!result && <p role="status">Loading finances…</p>}
      {error && (
        <div className="home-empty">
          <p role="alert">{error}</p>
          <button className="home-events-link" type="button" onClick={() => setAttempt(n => n + 1)}>
            Retry finances
          </button>
        </div>
      )}
      {summary && (
        <>
          <div className="home-balance">
            <span>Current Balance</span>
            <strong>{summary.balance === null ? "—" : money(summary.balance)}</strong>
          </div>
          <div className="home-money">
            <div><span>Income</span><strong>{money(summary.income)}</strong></div>
            <div><span>Expenses</span><strong>{money(summary.expenses)}</strong></div>
          </div>
          {summary.balance === null && <p>Set an opening balance on the Finance page.</p>}
        </>
      )}
    </section>
  );
}

function HomeAttendance({ state, onRetry, onEvents }: { state?: AttendanceState; onRetry: () => void; onEvents: () => void }) {
  const report = state && "report" in state ? state.report : undefined;
  const maximum = Math.max(1, ...(report?.monthly.map(month => month.average_attendees ?? 0) ?? []));
  return (
    <section className="home-card home-report">
      <div className="home-panel-heading">
        <h2>Your Attendance Report</h2>
        <span className="home-attendance-period">Last 6 months</span>
      </div>
      {!state ? <p className="home-empty" role="status">Loading attendance…</p>
        : "error" in state ? (
          <div className="home-empty">
            <p role="alert">{state.error}</p>
            <button className="home-events-link" type="button" onClick={onRetry}>Retry attendance</button>
          </div>
        ) : !report?.events.length ? (
          <div className="home-empty">
            <h3>No past events in this period</h3>
            <p>Attendance appears here once an event reaches its scheduled start time.</p>
          </div>
        ) : (
          <div className="home-attendance-content">
            <h3>Average attendees per event</h3>
            <ul className="home-attendance-chart">
              {report.monthly.map(month => {
                const label = new Date(`${month.month}-01T00:00:00Z`).toLocaleDateString(undefined, { month: "short", timeZone: "UTC" });
                return (
                  <li key={month.month}>
                    <span className="home-attendance-bar-label">
                      {month.average_attendees ?? "—"}{month.no_events && <span className="home-visually-hidden"> No events</span>}
                    </span>
                    <span className="home-attendance-track" aria-hidden="true">
                      <span style={{ height: `${(month.average_attendees ?? 0) / maximum * 100}%` }} />
                    </span>
                    <span>{label}</span>
                  </li>
                );
              })}
            </ul>

          </div>
        )}
      <button className="home-events-link" type="button" onClick={onEvents}>Attendance by event <span aria-hidden="true">↗</span></button>
    </section>
  );
}

export default function Home({ club, onMembers, onFinance, onEvents, onEditEvent }: Props) {
  const engagement = useEngagement(club.organization_id);
  const engagementReport = engagement?.report;
  const engagementCaption = !engagement ? "Loading…" : engagement.error ? "Engagement unavailable"
    : engagementReport?.threshold === null ? "Engagement settings in Members" : "Last 6 months";
  const [attempt, setAttempt] = useState(0);
  const memberCount = useDashboardData(club.organization_id, "memberCount", attempt);
  const totalMembers = memberCount && "data" in memberCount ? memberCount.data : undefined;
  const countError = memberCount && "error" in memberCount ? memberCount.error : undefined;
  const { attendance, latestMonth, retryAttendance } = useAttendanceReport(club.organization_id);

  return <div className="home-overview">
    <div className="home-metrics">
      <button className="home-card home-metric home-member-link" type="button" onClick={onMembers} aria-label="Total Members — open roster">
        <MetricIcon kind="members" /><span><span className="home-metric-label">Total Members</span><strong>{totalMembers ?? "—"}</strong><small>{!memberCount ? "Loading…" : countError ? "Count unavailable" : "View roster"}</small></span><span className="home-arrow" aria-hidden="true">↗</span>
      </button>
      <section className="home-card home-metric">
        <MetricIcon kind="calendar" />
        <div><h2 className="home-metric-label">Monthly Attendance</h2>
          <strong>{latestMonth?.total_attendees.toLocaleString() ?? "—"}</strong>
          {latestMonth && <small>{latestMonth.no_events ? "No past events this month" : "Check-ins this month"}</small>}
          {!latestMonth && <small>{attendance ? "Attendance unavailable" : "Loading…"}</small>}
        </div>
      </section>
      {([
        { label: "Active Members", kind: "active", count: engagementReport?.active },
        { label: "Inactive Members", kind: "inactive", count: engagementReport?.inactive },
      ] as const).map(({ label, kind, count }) => (
        <section className="home-card home-metric" key={kind}>
          <MetricIcon kind={kind} />
          <div><h2 className="home-metric-label">{label}</h2><strong>{count ?? "—"}</strong><small>{engagementCaption}</small></div>
        </section>
      ))}
    </div>
    {countError && <div className="home-load-error"><p role="alert">{countError}</p><button type="button" onClick={() => setAttempt(n => n + 1)}>Retry member count</button></div>}

    <div className="home-panels">
      <HomeAttendance state={attendance} onEvents={onEvents} onRetry={retryAttendance} />
      <HomeFinance clubId={club.organization_id} onFinance={onFinance} />
      <HomeEvents clubId={club.organization_id} upcoming={false} onEvents={onEvents} onEditEvent={onEditEvent} />
      <HomeEvents clubId={club.organization_id} upcoming onEvents={onEvents} onEditEvent={onEditEvent} />
    </div>
  </div>;
}
