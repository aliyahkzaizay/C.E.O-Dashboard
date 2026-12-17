import { useInvalidateDashboardData } from "../hooks/useDashboardData";
import { useEventClock } from "../hooks/useEventClock";
import { useEffect, useId, useRef, useState } from "react";
import type { Club } from "../hooks/useClubs";
import { deleteEvent, eventAction, eventDateStatus, listEvents } from "../lib/events";
import type { CeoEvent, EventPage } from "../lib/events";
import EventAttendanceChart from "../components/EventAttendanceChart";
import EventDetails, { type EventDetailsEvent } from "../components/EventDetails";
import EventForm from "../components/EventForm";
import "./Events.css";

const PAGE_SIZE = 20;

type RowActionsProps = {
  event: CeoEvent;
  disabled: boolean;
  onEdit: () => void;
  onCheckIn: () => void;
  onAttendance: () => void;
  onArchive: () => void;
  onDelete: () => void;
};

/** Keep secondary actions in a keyboard-accessible, light-dismiss popover. */
function EventRowActions({ event, disabled, onEdit, onCheckIn, onAttendance, onArchive, onDelete }: RowActionsProps) {
  const id = useId();
  const popover = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  function close() { popover.current?.hidePopover(); trigger.current?.focus(); }
  function archiveEvent() {
    close();
    if (window.confirm(`Archive "${event.event_name}"? This closes check-in. Its attendance remains available under Show archived.`)) onArchive();
  }
  function confirmDelete() {
    close();
    if (window.confirm(`Permanently delete "${event.event_name}"? This cannot be undone.`)) onDelete();
  }
  const canDelete = !event.check_in_open && !event.attendance_finalized_at;
  return <>
    <button ref={trigger} type="button" className="event-more" disabled={disabled}
      popoverTarget={id} aria-label={`Actions for ${event.event_name}`}
      onClick={() => {
        const rect = trigger.current?.getBoundingClientRect();
        if (rect && popover.current) {
          popover.current.style.left = `${Math.max(8, Math.min(rect.right - 220, window.innerWidth - 228))}px`;
          popover.current.style.top = `${Math.max(8, Math.min(rect.bottom + 6, window.innerHeight - (event.archived_at ? 110 : 260)))}px`;
        }
      }}><svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg></button>
    <div ref={popover} id={id} popover="auto" className="event-action-popover" aria-label={`Actions for ${event.event_name}`}>
      {!event.archived_at && <>
        <button type="button" onClick={() => { close(); onEdit(); }}>Edit event</button>
        {event.status !== "cancelled" && !event.attendance_finalized_at && (
          <button type="button" onClick={() => { close(); onCheckIn(); }}>Manage check-in</button>
        )}
      </>}
      <button type="button" onClick={() => { close(); onAttendance(); }}>View attendance</button>
      {!event.archived_at && <>
        <hr />
        <button className="event-danger" type="button" onClick={archiveEvent}>Archive event</button>
      </>}
      {canDelete && <button className="event-danger" type="button" onClick={confirmDelete}>Delete event</button>}
    </div>
  </>;
}

/** Display only the selected club's events; parent keys this page by club ID. */
export default function Events({ club, initialEvent, onCheckIn }: {
  club: Club;
  initialEvent?: CeoEvent | null;
  onCheckIn: (eventId: string) => void;
}) {
  const invalidateDashboard = useInvalidateDashboardData(club.organization_id);
  const [offset, setOffset] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [showArchived, setShowArchived] = useState(false);
  const [result, setResult] = useState<{ key: string; data?: EventPage; error?: string } | null>(null);
  const [viewing, setViewing] = useState<{ event: EventDetailsEvent; attendanceOnly?: boolean } | null>(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<CeoEvent | null>(() => initialEvent?.organization_id === club.organization_id && !initialEvent.archived_at ? initialEvent : null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");
  const actionInFlight = useRef(false);
  const addButton = useRef<HTMLButtonElement>(null);

  const key = JSON.stringify([offset, attempt, showArchived]);
  const current = result?.key === key ? result : null;
  const data = current?.data;
  const loading = !current;

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    void listEvents(club.organization_id, offset, controller.signal, showArchived, PAGE_SIZE).then(page => {
      if (!active) return;
      if (offset > 0 && offset >= page.total) { setOffset(Math.max(0, Math.ceil(page.total / PAGE_SIZE) - 1) * PAGE_SIZE); return; }
      setResult({ key, data: page });
    }).catch(error => {
      if (active) setResult({ key, error: error instanceof Error ? error.message : "Unable to load events." });
    });
    return () => { active = false; controller.abort(); };
  }, [club.organization_id, offset, key, showArchived]);

  function closeForm() { setAdding(false); setEditing(null); addButton.current?.focus(); }

  async function removeEvent(event: CeoEvent, permanent: boolean) {
    if (actionInFlight.current) return;
    actionInFlight.current = true;
    setBusyId(event.event_id);
    setActionError("");
    try {
      if (permanent) await deleteEvent(club.organization_id, event.event_id);
      else await eventAction(club.organization_id, event.event_id, "archive");
      invalidateDashboard("events", "upcoming", "attendance", "engagement");
      setNotice(permanent ? "Event deleted." : "Event archived.");
      setAttempt(n => n + 1);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Action failed.");
    } finally {
      actionInFlight.current = false;
      setBusyId(null);
    }
  }

  const now = useEventClock();

  return <div className="events-page">
    {viewing && <EventDetails key={viewing.event.event_id} event={data?.items.find(item=>item.event_id===viewing.event.event_id) ?? viewing.event} attendanceOnly={viewing.attendanceOnly} organizationId={club.organization_id} identifierLabel={club.matching_method === "external_id" ? club.member_identifier_label : "External member ID"} onAttendanceChanged={() => { invalidateDashboard("attendance", "engagement", "memberCount"); setAttempt(value => value + 1); }} onClose={()=>setViewing(null)} />}
    <EventAttendanceChart clubId={club.organization_id} revision={attempt}
      onAttendance={event => setViewing({ event, attendanceOnly: true })} />
    <section className="events-card" aria-labelledby="events-heading">
      <div className="events-heading">
        <div><h2 id="events-heading">Club events</h2><p>{club.organization_name}</p></div>
        <div className="events-toolbar">
          <label className="events-archive-filter"><input type="checkbox" checked={showArchived} onChange={e => { setShowArchived(e.target.checked); setOffset(0); }} /> Show archived</label>
          <button ref={addButton} className="event-primary" type="button" disabled={adding || !!editing || !!busyId} aria-expanded={adding} onClick={() => { setEditing(null); setAdding(true); setNotice(""); }}><span aria-hidden="true">+</span> Create event</button>
        </div>
      </div>

      {(adding || editing) && <EventForm key={editing?.event_id ?? "new"} event={editing ?? undefined} organizationId={club.organization_id} onCancel={closeForm} onSaved={() => { invalidateDashboard("events", "upcoming", "attendance", "engagement"); const wasEditing = !!editing; closeForm(); setAttempt(n => n + 1); setNotice(wasEditing ? "Event updated." : "Event added."); }} />}
      {notice && <p className="event-notice event-success" role="status">{notice}</p>}
      {actionError && <p className="event-notice event-error" role="alert">{actionError}</p>}
      <div aria-busy={loading}>
        {loading ? <p className="event-empty" role="status">Loading events…</p>
          : current?.error ? <div className="event-empty"><p role="alert">{current.error}</p><button type="button" onClick={() => setAttempt(n => n + 1)}>Retry</button></div>
          : data && data.total === 0 ? <div className="event-empty"><div className="event-empty-icon" aria-hidden="true">▦</div><h3>No events yet</h3><p>Create your first event to get started.</p></div>
          : data && <>
            <div className="event-table-scroll" tabIndex={0} role="region" aria-label="Events table">
              <table>
                <thead><tr><th scope="col">Event</th><th scope="col">Date &amp; time</th><th scope="col">Type</th><th scope="col">Status</th><th scope="col" className="event-actions-cell"><span className="events-sr-only">Actions</span></th></tr></thead>
                <tbody>{data.items.map(e => {
                  const status = eventDateStatus(e, now);
                  return <tr key={e.event_id}>
                    <td className="event-name"><button type="button" className="event-title-link" onClick={()=>setViewing({ event: e })}>{e.event_name}</button></td>
                    <td className="event-date"><time dateTime={e.starts_at}>{new Date(e.starts_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}<small>{new Date(e.starts_at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZoneName: "short" })}</small></time></td>
                    <td>{e.event_type ?? "—"}</td>
                    <td><div className="event-status-badges">
                      <span className={`event-badge ${status.toLowerCase()}`}>{status}</span>
                      {e.check_in_open && <span className="event-badge open">Check-in open</span>}
                    </div></td>
                    <td className="event-actions-cell"><EventRowActions event={e} disabled={!!busyId || adding || !!editing}
                      onEdit={() => { setAdding(false); setEditing(e); setNotice(""); }}
                      onCheckIn={() => onCheckIn(e.event_id)}
                      onAttendance={() => setViewing({ event: e, attendanceOnly: true })}
                      onArchive={() => { void removeEvent(e, false); }}
                      onDelete={() => { void removeEvent(e, true); }} /></td>
                  </tr>;
                })}</tbody>
              </table>
            </div>
            <div className="event-pagination">
              <p>{offset + 1}–{offset + data.items.length} of {data.total} events</p>
              <div>
                <button type="button" disabled={offset === 0} onClick={() => setOffset(n => Math.max(0, n - PAGE_SIZE))}>Previous</button>
                <span>Page {Math.floor(offset / PAGE_SIZE) + 1} of {Math.ceil(data.total / PAGE_SIZE)}</span>
                <button type="button" disabled={offset + PAGE_SIZE >= data.total} onClick={() => setOffset(n => n + PAGE_SIZE)}>Next</button>
              </div>
            </div>
          </>}
      </div>
    </section>
  </div>;
}
