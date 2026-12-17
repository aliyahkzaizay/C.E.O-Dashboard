import { useInvalidateDashboardData } from "../hooks/useDashboardData";
import { useEffect, useId, useRef, useState } from "react";
import EventDetails from "../components/EventDetails";
import CheckInSharePanel from "../components/CheckInSharePanel";
import { eventAction, getEvent, type CeoEvent, type EventAction } from "../lib/events";
import { ATTENDANCE_REFRESH_INTERVAL, loadEventAttendance } from "../lib/eventAttendance";
import { EVENT_TIME_ZONE, formatEventTime } from "../lib/eventTime";
import "./Events.css";

const eventDate = new Intl.DateTimeFormat(undefined, {
  weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: EVENT_TIME_ZONE,
});
const checkInTime = new Intl.DateTimeFormat(undefined, {
  hour: "numeric", minute: "2-digit", timeZone: EVENT_TIME_ZONE,
});

function AttendancePreview({ organizationId, eventId, revision, onOpen }: {
  organizationId: string;
  eventId: string;
  revision: number;
  onOpen: () => void;
}) {
  const heading = useId();
  const [attendance, setAttendance] = useState<Awaited<ReturnType<typeof loadEventAttendance>>>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    let inFlight = false;
    async function refresh() {
      if (inFlight || document.visibilityState === "hidden") return;
      inFlight = true;
      try {
        const result = await loadEventAttendance(organizationId, eventId, {
          offset: 0, limit: 2, latestFirst: true, signal: controller.signal,
        });
        if (!controller.signal.aborted) {
          setAttendance(result);
          setFailed(false);
        }
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      } finally {
        inFlight = false;
      }
    }
    void refresh();
    const timer = window.setInterval(refresh, ATTENDANCE_REFRESH_INTERVAL);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [organizationId, eventId, revision]);

  return <section className="share-panel-card" aria-labelledby={heading}>
    <h3 id={heading}>Attendance</h3>
    <p className="share-panel-hint">Review check-ins or mark someone present.</p>
    {attendance && <p className="share-panel-attendance-count" role="status"><strong>{attendance.count}</strong> checked in</p>}
    {attendance?.rows.length ? <ul className="share-panel-attendees" aria-label="Recent check-ins">
      {attendance.rows.map(row => {
        const name = row.guest_name ?? row.member?.name ?? "Name unavailable";
        const initials = name.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join("").toUpperCase();
        return <li key={row.attendance_id}>
          <span className="share-panel-avatar" aria-hidden="true">{initials}</span>
          <div><strong>{name}</strong><small>{row.check_in_method === "officer" ? "Marked by officer" : "QR code"}</small></div>
          <time dateTime={row.check_in_time}>{checkInTime.format(new Date(row.check_in_time))}</time>
        </li>;
      })}
    </ul> : null}
    {failed && <p role="status" className="share-panel-hint">
      {attendance ? "Couldn’t refresh attendance. Showing the last results." : "Attendance preview unavailable."}
    </p>}
    {!attendance && !failed && <p role="status" className="share-panel-hint">Loading attendance…</p>}
    <button type="button" className="share-panel-button share-panel-view-attendance" aria-haspopup="dialog" onClick={onOpen}>
      View attendance <span aria-hidden="true">→</span>
    </button>
  </section>;
}

export default function EventCheckIn({ organizationId, eventId, identifierLabel, onBack }: {
  organizationId: string;
  eventId: string;
  identifierLabel: string;
  onBack: () => void;
}) {
  const invalidateDashboard = useInvalidateDashboardData(organizationId);
  const [showAttendance, setShowAttendance] = useState(false);
  const [event, setEvent] = useState<CeoEvent>();
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  const [attempt, setAttempt] = useState(0);
  const [attendanceRevision, setAttendanceRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void getEvent(organizationId, eventId, controller.signal).then(data => {
      if (!controller.signal.aborted) setEvent(data);
    }).catch(err => {
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Couldn’t load this event.");
    });
    return () => controller.abort();
  }, [organizationId, eventId, attempt]);

  async function saveAction(action: EventAction) {
    if (inFlight.current) throw new Error("A check-in change is already in progress.");
    inFlight.current = true;
    try {
      const settings = await eventAction(organizationId, eventId, action);
      invalidateDashboard("events", "upcoming", "attendance", "engagement");
      setEvent(current => current ? { ...current, ...settings } : current);
    } finally {
      inFlight.current = false;
    }
  }

  return (
    <section className="events-page event-check-in-page" aria-label="Event check-in">
      <button type="button" autoFocus onClick={onBack}>← Back to events</button>
      {error ? (
        <div><p role="alert">{error}</p><button type="button" onClick={() => {
          setError("");
          setAttempt(value => value + 1);
        }}>Retry</button></div>
      ) : !event ? <p role="status">Loading event check-in…</p>
        : event.archived_at ? <p>This event is archived.</p>
        : <>
          <CheckInSharePanel
            token={event.check_in_token}
            eventName={event.event_name}
            eventMetadata={<div className="share-panel-event-metadata">
              <time dateTime={event.starts_at}>{eventDate.format(new Date(event.starts_at))}</time>
              <span>{formatEventTime(event)}</span>
              {event.location && <span>{event.location}</span>}
            </div>}
            attendance={<AttendancePreview organizationId={organizationId} eventId={event.event_id}
              revision={attendanceRevision} onOpen={() => setShowAttendance(true)} />}
            isOpen={event.check_in_open}
            canToggle={event.status !== "cancelled" && !event.attendance_finalized_at}
            disabledReason={event.status === "cancelled" ? "This event was cancelled." : event.attendance_finalized_at ? "Attendance is finalized." : undefined}
            onSetOpen={open => saveAction(open ? "open-checkin" : "close-checkin")}
          />
          {showAttendance && (
            <EventDetails event={event} organizationId={organizationId} identifierLabel={identifierLabel}
              attendanceOnly onClose={() => setShowAttendance(false)}
              onAttendanceChanged={() => {
                setAttendanceRevision(value => value + 1);
                invalidateDashboard("attendance", "engagement", "memberCount");
              }} />
          )}
        </>}
    </section>
  );
}
