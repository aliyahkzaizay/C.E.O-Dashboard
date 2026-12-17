import { useEffect, useId, useRef, useState } from "react";
import { getSupabase } from "../lib/supabase";
import { manageOfficerAttendance, type AttendanceAction } from "../lib/officerAttendance";
import AttendanceRoster from "./AttendanceRoster";
import AddAttendanceAttendee from "./AddAttendanceAttendee";
import "./EventAttendance.css";

const PAGE_SIZE = 25;
const REFRESH_INTERVAL = 15000;

type Attendee = {
  attendance_id: string;
  guest_name: string | null;
  check_in_method: "public" | "officer";
  check_in_time: string;
  member: { name: string } | null;
};

type Result = { page: number; attempt: number } & (
  { rows: Attendee[]; count: number } | { error: true }
);

/** Reads confirmed attendance through the signed-in officer's database policy. */
export default function EventAttendance({ organizationId, eventId, onAttendanceChanged, showManualEntry = false, identifierLabel = "External member ID" }: {
  organizationId: string;
  eventId: string;
  onAttendanceChanged?: () => void;
  showManualEntry?: boolean;
  identifierLabel?: string;
}) {
  const heading = useId();
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [writeError, setWriteError] = useState("");
  const [page, setPage] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Result>();
  const [view, setView] = useState<"overview" | "roster" | "add">("overview");
  const [undoAttendee, setUndoAttendee] = useState<Attendee | null>(null);
  const [revision, setRevision] = useState(0);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const current = result?.page === page && result.attempt === attempt ? result : undefined;

  useEffect(() => {
    const controller = new AbortController();
    let timer: number | undefined;
    let hasData = false;
    async function load() {
      try {
        const { data, count, error } = await getSupabase().from("attendance")
          .select("attendance_id, check_in_time, guest_name, check_in_method, member:members!attendance_member_same_club(name)", { count: "exact" })
          .eq("organization_id", organizationId)
          .eq("event_id", eventId)
          .is("voided_at", null)
          .order("check_in_time")
          .order("attendance_id")
          .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1)
          .abortSignal(controller.signal)
          .returns<Attendee[]>();
        if (error || data === null || count === null) throw new Error("Attendance unavailable");
        if (controller.signal.aborted) return;
        hasData = true;
        setResult({ page, attempt, rows: data, count });
        setRefreshFailed(false);
        setRevision(value => value + 1);
      } catch {
        if (controller.signal.aborted) return;
        if (!hasData) setResult({ page, attempt, error: true });
        setRefreshFailed(true);
      } finally {
        if (!controller.signal.aborted) {
          timer = window.setTimeout(() => {
            if (document.visibilityState === "visible") void load();
            else document.addEventListener("visibilitychange", loadWhenVisible);
          }, REFRESH_INTERVAL);
        }
      }
    }
    function loadWhenVisible() {
      if (document.visibilityState !== "visible") return;
      document.removeEventListener("visibilitychange", loadWhenVisible);
      void load();
    }
    void load();
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", loadWhenVisible);
      controller.abort();
    };
  }, [organizationId, eventId, page, attempt]);

  function retry() {
    setAttempt(value => value + 1);
  }

  async function save(action: AttendanceAction) {
    if (pending.current) return false;
    pending.current = true;
    setBusy(true);
    setWriteError("");
    try {
      await manageOfficerAttendance(organizationId, eventId, action);
      retry();
      setRevision(value => value + 1);
      onAttendanceChanged?.();
      if (action.type !== "mark") {
        setUndoAttendee(null);
        setView("overview");
      }
      return true;
    } catch (error) {
      setWriteError(error instanceof Error ? error.message : "Couldn’t save attendance.");
      return false;
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  function showOverview() {
    setWriteError("");
    setUndoAttendee(null);
    setView("overview");
  }

  if (undoAttendee) {
    const name = undoAttendee.guest_name ?? undoAttendee.member?.name;
    return (
      <section className="event-attendance" aria-labelledby={heading}>
        <div className="event-attendance-body">
          <h3 id={heading}>Undo check-in</h3>
          <p>{name ? `Remove ${name}’s check-in for this event?` : "Remove this check-in for the event?"}</p>
          {!undoAttendee.guest_name && <p>The person stays on the club roster.</p>}
          {writeError && <p role="alert">{writeError}</p>}
        </div>
        <footer className="event-attendance-footer">
          <button type="button" autoFocus disabled={busy} onClick={showOverview}>Cancel</button>
          <button type="button" disabled={busy} onClick={() => void save({
            type: "undo", id: undoAttendee.attendance_id, details: { check_in_time: undoAttendee.check_in_time },
          })}>{busy ? "Saving…" : "Undo check-in"}</button>
        </footer>
      </section>
    );
  }

  if (view === "add") {
    return (
      <section className="event-attendance" aria-labelledby={heading}>
        <AddAttendanceAttendee organizationId={organizationId} identifierLabel={identifierLabel}
          headingId={heading} onClose={showOverview} busy={busy} error={writeError}
          onClearError={() => setWriteError("")} onSave={async action => { await save(action); }} />
      </section>
    );
  }

  if (view === "roster") {
    return (
      <section className="event-attendance" aria-labelledby={heading}>
        <div className="event-attendance-body event-attendance-roster-view">
        <button type="button" className="event-attendance-back" autoFocus
          disabled={busy} onClick={showOverview}>← Back to attendance</button>
        <h3 id={heading}>Mark attendance</h3>
        {writeError && <p role="alert">{writeError}</p>}
        <AttendanceRoster organizationId={organizationId} eventId={eventId} revision={revision}
          busy={busy} onMark={id => save({ type: "mark", id })} />
        </div>
        <footer className="event-attendance-footer">
          <button type="button" className="event-attendance-primary" disabled={busy} onClick={showOverview}>Done</button>
        </footer>
      </section>
    );
  }

  if (showManualEntry && current && "error" in current) {
    return (
      <section className="event-attendance" aria-labelledby={heading}>
        <div className="event-attendance-body event-attendance-load-error">
          <div role="alert">
            <span className="event-attendance-error-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor"
                strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="10" />
                <path d="M12 7v6m0 4h.01" />
              </svg>
            </span>
            <h3 id={heading}>Attendance couldn’t load</h3>
            <p>We couldn’t load the latest check-ins. Try again to reload attendance.</p>
          </div>
          <button type="button" className="event-attendance-primary" onClick={retry}>
            <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none"
              stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M20 4v5h-5M4 20v-5h5M4 10a8 8 0 0 1 14-4l2 3M20 14a8 8 0 0 1-14 4l-2-3" />
            </svg>
            Retry
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="event-attendance" aria-labelledby={heading}>
      <div className="event-attendance-body event-attendance-overview">
      <h3 id={heading} className={showManualEntry ? "event-attendance-sr-only" : undefined}>Attendance</h3>
      {!current ? <p role="status">Loading attendance…</p>
        : "error" in current ? <p role="alert">Couldn’t load attendance.</p>
        : <>
          <div className={`event-attendance-summary${current.count === 0 ? " event-attendance-summary--empty" : ""}`}>
          <p className="event-attendance-total" role="status"><strong>{current.count}</strong>{" "}
            {current.count === 1 ? "person" : "people"} checked in</p>
          <div className="event-attendance-refresh-status">
            <p className="event-attendance-live">Attendance refreshes automatically</p>
            {!refreshFailed && (
              <span className="event-attendance-up-to-date">
                <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none"
                  stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M20 4v5h-5M4 20v-5h5M4 10a8 8 0 0 1 14-4l2 3M20 14a8 8 0 0 1-14 4l-2-3" />
                </svg>
                Up to date
              </span>
            )}
          </div>
          </div>
          {current.rows.length ? (
            <div className="event-attendance-results">
              <div className="event-attendance-columns" aria-hidden="true"><span>Attendee</span>{showManualEntry && <span>Check-in method</span>}<span>Time</span></div>
              <ul className="event-attendance-list">
              {current.rows.map(row => (
                <li key={row.attendance_id}>
                  <strong className="event-attendance-person">
                    <span className="event-attendance-initials" aria-hidden="true">{(row.guest_name ?? row.member?.name)?.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join("").toUpperCase() || "?"}</span>
                    {row.guest_name ?? row.member?.name ?? "Name unavailable"}
                    {row.guest_name && <small>Guest</small>}
                  </strong>
                  {showManualEntry && (
                    <span className="event-attendance-method">
                      <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none"
                        stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        {row.check_in_method === "officer" ? (
                          <>
                            <circle cx="9" cy="7" r="4" />
                            <path d="M2 21v-2a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v2m1-11 2 2 4-4" />
                          </>
                        ) : (
                          <path d="M3 3h6v6H3zm12 0h6v6h-6zM3 15h6v6H3zM15 14v3m0 4h3m3-7h-3m3 4v3" />
                        )}
                      </svg>
                      {row.check_in_method === "officer" ? "Marked by officer" : "QR"}
                    </span>
                  )}
                  <div className="event-attendance-row-end">
                    <time dateTime={row.check_in_time}>{new Date(row.check_in_time).toLocaleString(undefined, {
                      ...(showManualEntry ? {} : { month: "short", day: "numeric" }),
                      hour: "numeric", minute: "2-digit",
                    })}</time>
                    {showManualEntry && (
                      <button type="button" className="event-attendance-undo"
                        aria-label={row.member?.name ? `Undo check-in for ${row.member.name}` : undefined}
                        onClick={() => setUndoAttendee(row)}>Undo check-in</button>
                    )}
                  </div>
                </li>
              ))}
              </ul>
            </div>
          ) : null}
          {(page > 0 || current.count > PAGE_SIZE) && (
            <div className="event-attendance-pagination">
              <button type="button" disabled={page === 0} onClick={() => setPage(value => value - 1)}>Previous</button>
              <button type="button" disabled={(page + 1) * PAGE_SIZE >= current.count} onClick={() => setPage(value => value + 1)}>Next</button>
            </div>
          )}
        </>}
      {refreshFailed && current && (
        <div className="event-attendance-actions">
          {"rows" in current && <p role="status">Couldn’t refresh attendance. Showing the last results.</p>}
          <button type="button" onClick={retry}>Retry</button>
        </div>
      )}
      </div>
      {showManualEntry && (
        <footer className="event-attendance-footer">
          <button type="button" onClick={() => setView("add")}>Add attendee</button>
          <button type="button" className="event-attendance-primary"
            onClick={() => setView("roster")}>Mark attendance</button>
        </footer>
      )}
    </section>
  );
}
