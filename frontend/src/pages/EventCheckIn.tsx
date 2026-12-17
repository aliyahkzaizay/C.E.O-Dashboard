import { useInvalidateDashboardData } from "../hooks/useDashboardData";
import { useEffect, useRef, useState } from "react";
import EventDetails from "../components/EventDetails";
import CheckInSharePanel from "../components/CheckInSharePanel";
import { eventAction, getEvent, type CeoEvent, type EventAction } from "../lib/events";
import "./Events.css";

export default function EventCheckIn({ organizationId, clubName, eventId, identifierLabel, onBack }: {
  organizationId: string;
  clubName: string;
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
            clubName={clubName}
            officerActions={
              <button type="button" className="share-panel-button" aria-haspopup="dialog"
                onClick={() => setShowAttendance(true)}>
                View attendance
              </button>
            }
            isOpen={event.check_in_open}
            canToggle={event.status !== "cancelled" && !event.attendance_finalized_at}
            disabledReason={event.status === "cancelled" ? "This event was cancelled." : event.attendance_finalized_at ? "Attendance is finalized." : undefined}
            onSetOpen={open => saveAction(open ? "open-checkin" : "close-checkin")}
          />
          {showAttendance && (
            <EventDetails event={event} organizationId={organizationId} identifierLabel={identifierLabel}
              attendanceOnly onClose={() => setShowAttendance(false)}
              onAttendanceChanged={() => invalidateDashboard("attendance", "engagement", "memberCount")} />
          )}
        </>}
    </section>
  );
}
