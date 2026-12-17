import { useInvalidateDashboardData } from "../hooks/useDashboardData";
import { useEventClock } from "../hooks/useEventClock";
import { useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { currentAcademicStartYear, loadClubAcademicStartYear } from "../lib/academicYear";
import type { Club } from "../hooks/useClubs";
import { deleteEvent, eventAction, eventDateStatus, listEvents } from "../lib/events";
import type { CeoEvent, EventListPeriod, EventPage } from "../lib/events";
import { EVENT_TIME_ZONE, formatEventTime } from "../lib/eventTime";
import EventCalendar from "../components/EventCalendar";
import EventAttendanceChart from "../components/EventAttendanceChart";
import EventDetails, { type EventDetailsEvent } from "../components/EventDetails";
import EventForm from "../components/EventForm";
import "./Events.css";

const PAGE_SIZE = 20;

type ViewingEvent = { event: CeoEvent; attendanceOnly?: false }
  | { event: EventDetailsEvent; attendanceOnly: true };

export type EventsReturnState = {
  clubId: string;
  eventId: string;
  period: EventListPeriod;
  season: string;
  search: string;
  offset: number;
  showArchived: boolean;
  viewScrollTop: number;
  pageScrollTop: number;
  rowTop?: number;
};

function canManageCheckIn(event: CeoEvent) {
  return !event.archived_at && event.status !== "cancelled" && !event.attendance_finalized_at;
}

type RowActionsProps = {
  event: CeoEvent;
  disabled: boolean;
  onEdit: () => void;
  onCheckIn?: () => void;
  onArchive: () => void;
  onDelete: () => void;
};

/** Keep secondary actions in a keyboard-accessible, light-dismiss popover. */
function EventRowActions({ event, disabled, onEdit, onCheckIn, onArchive, onDelete }: RowActionsProps) {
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
        {onCheckIn && canManageCheckIn(event) && (
          <button type="button" onClick={() => { close(); onCheckIn(); }}>Manage check-in</button>
        )}
      </>}
      {!event.archived_at && <>
        <hr />
        <button className="event-danger" type="button" onClick={archiveEvent}>Archive event</button>
      </>}
      {canDelete && <button className="event-danger" type="button" onClick={confirmDelete}>Delete event</button>}
    </div>
  </>;
}

/** Display only the selected club's events; parent keys this page by club ID. */
export default function Events({ club, initialEvent, headerActions, returnState, onCheckIn }: {
  club: Club;
  initialEvent?: CeoEvent | null;
  headerActions: HTMLDivElement | null;
  returnState?: EventsReturnState;
  onCheckIn: (state: EventsReturnState) => void;
}) {
  const invalidateDashboard = useInvalidateDashboardData(club.organization_id);
  const [academicYear, setAcademicYear] = useState<number>();
  const [yearError, setYearError] = useState(false);
  const [yearAttempt, setYearAttempt] = useState(0);
  const [season, setSeason] = useState(returnState?.season ?? "all");
  const semester = academicYear === undefined
    ? undefined
    : `${season}-${season === "spring" ? academicYear + 1 : academicYear}`;
  const [search, setSearch] = useState(returnState?.search ?? "");
  const term = search.trim();
  const [period, setPeriod] = useState<EventListPeriod>(returnState?.period ?? "upcoming");
  const [offset, setOffset] = useState(returnState?.offset ?? 0);
  const [attempt, setAttempt] = useState(0);
  const [showArchived, setShowArchived] = useState(returnState?.showArchived ?? false);
  const [result, setResult] = useState<{ key: string; data?: EventPage; error?: string } | null>(null);
  const [countSnapshot, setCountSnapshot] = useState<{
    key: string;
    revision?: number;
    counts: Partial<Record<EventListPeriod, number>>;
  }>();
  const readCountSnapshot = useEffectEvent(() => countSnapshot);
  const [viewing, setViewing] = useState<ViewingEvent | null>(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<CeoEvent | null>(() => initialEvent?.organization_id === club.organization_id && !initialEvent.archived_at ? initialEvent : null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");
  const actionInFlight = useRef(false);
  const addButton = useRef<HTMLButtonElement>(null);
  const bottomLink = useRef<HTMLAnchorElement>(null);
  const [atBottom, setAtBottom] = useState(false);
  const pageRef = useRef<HTMLDivElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);
  const pendingResultsAnimation = useRef(false);
  const pendingReturn = useRef(returnState);

  const countKey = JSON.stringify([club.organization_id, showArchived, term, semester]);
  const key = JSON.stringify([period, offset, attempt, countKey]);
  const current = result?.key === key ? result : null;
  const data = current?.data;
  const loading = !current;
  const counts = countSnapshot?.key === countKey || (loading && !yearError) ? countSnapshot?.counts : undefined;

  useLayoutEffect(() => {
    if (!current || !pendingResultsAnimation.current) return;
    pendingResultsAnimation.current = false;
    if (!current.data || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const animation = resultsRef.current?.animate(
      [{ opacity: 0.35, transform: "translateY(6px)" }, { opacity: 1, transform: "translateY(0)" }],
      { duration: 170, easing: "ease-out" },
    );
    return () => animation?.cancel();
  }, [current]);

  useEffect(() => {
    const link = bottomLink.current;
    if (!link) return;
    const observer = new IntersectionObserver(([entry]) => setAtBottom(entry.isIntersecting), { threshold: 0.25 });
    observer.observe(link);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const state = pendingReturn.current;
    const page = pageRef.current;
    if (!state || !page || !data) return;
    const frame = window.requestAnimationFrame(() => {
      pendingReturn.current = undefined;
      const view = page.closest<HTMLElement>(".dashboard-view");
      const row = page.querySelector<HTMLElement>(`[data-event-id="${CSS.escape(state.eventId)}"]`);
      const focusTarget = row?.querySelector<HTMLElement>("[data-manage-check-in]")
        ?? row?.querySelector<HTMLElement>(".event-row-action-link")
        ?? row?.querySelector<HTMLElement>(".event-title-link")
        ?? page.querySelector<HTMLElement>('.events-periods button[aria-pressed="true"]');

      focusTarget?.focus({ preventScroll: true });
      view?.scrollTo({ top: state.viewScrollTop, behavior: "instant" });
      window.scrollTo({ top: state.pageScrollTop, behavior: "instant" });
      // Keep a visible originating row in the same place if the list or chart changed height.
      if (row && state.rowTop !== undefined) {
        const delta = row.getBoundingClientRect().top - state.rowTop;
        if (view && getComputedStyle(view).overflowY === "auto") view.scrollBy({ top: delta, behavior: "instant" });
        else window.scrollBy({ top: delta, behavior: "instant" });
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [data]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    const controller = new AbortController();
    void loadClubAcademicStartYear(club.organization_id, controller.signal).then(year => {
      if (!controller.signal.aborted) setAcademicYear(year ?? currentAcademicStartYear());
    }).catch(() => {
      if (!controller.signal.aborted) setYearError(true);
    });
    return () => controller.abort();
  }, [club.organization_id, yearAttempt]);

  useEffect(() => {
    if (!semester) return;
    const controller = new AbortController();
    let active = true;
    const otherPeriod = period === "upcoming" ? "past" : "upcoming";
    const filters = { search: term, semester };
    const snapshot = readCountSnapshot();
    const cached = snapshot?.key === countKey ? snapshot : undefined;
    const refreshOtherCount = cached?.revision !== attempt || cached.counts[otherPeriod] === undefined;
    const timer = window.setTimeout(() => {
      void Promise.all([
        listEvents(club.organization_id, offset, controller.signal, showArchived, PAGE_SIZE, period, filters),
        refreshOtherCount
          ? listEvents(club.organization_id, 0, controller.signal, showArchived, 1, otherPeriod, filters).catch(() => null)
          : Promise.resolve(null),
      ]).then(([page, otherPage]) => {
        if (!active) return;
        setCountSnapshot({
          key: countKey,
          revision: otherPage ? attempt : cached?.revision,
          counts: { ...cached?.counts, [period]: page.total, ...(otherPage && { [otherPeriod]: otherPage.total }) },
        });
        if (offset > 0 && offset >= page.total) { setOffset(Math.max(0, Math.ceil(page.total / PAGE_SIZE) - 1) * PAGE_SIZE); return; }
        setResult({ key, data: page });
      }).catch(error => {
        if (active) setResult({ key, error: error instanceof Error ? error.message : "Unable to load events." });
      });
    }, term ? 250 : 0);
    return () => { active = false; window.clearTimeout(timer); controller.abort(); };
  }, [club.organization_id, offset, key, countKey, attempt, showArchived, period, term, semester]);

  useEffect(() => {
    if (period !== "upcoming" || !data?.items.length) return;
    const now = Date.now();
    const nextEnd = Math.min(...data.items
      .map(event => Date.parse(event.ends_at ?? event.starts_at))
      .filter(end => end > now));
    if (!Number.isFinite(nextEnd)) return;
    const timer = window.setTimeout(() => setAttempt(value => value + 1), Math.min(nextEnd - now + 100, 2_147_483_647));
    return () => window.clearTimeout(timer);
  }, [data, period]);

  function closeForm() { setAdding(false); setEditing(null); addButton.current?.focus(); }

  function openCheckIn(eventId: string) {
    const page = pageRef.current;
    const view = page?.closest<HTMLElement>(".dashboard-view");
    const row = page?.querySelector<HTMLElement>(`[data-event-id="${CSS.escape(eventId)}"]`);
    const rect = row?.getBoundingClientRect();
    const bounds = view?.getBoundingClientRect();
    const visible = rect && rect.bottom > Math.max(0, bounds?.top ?? 0)
      && rect.top < Math.min(window.innerHeight, bounds?.bottom ?? window.innerHeight);
    onCheckIn({
      clubId: club.organization_id, eventId, period, season, search, offset, showArchived,
      viewScrollTop: view?.scrollTop ?? 0, pageScrollTop: window.scrollY,
      rowTop: visible ? rect.top : undefined,
    });
  }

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
  const listedEvent = viewing && data?.items.find(item => item.event_id === viewing.event.event_id);
  const checkInEvent = viewing && !viewing.attendanceOnly ? listedEvent ?? viewing.event : null;

  return <div className="events-page" ref={pageRef}>
    {headerActions && createPortal(
      <button ref={addButton} className="events-create-button" type="button" disabled={!!editing || !!busyId}
        aria-haspopup="dialog" onClick={() => { setEditing(null); setAdding(true); setNotice(""); }}>
        <span aria-hidden="true">+</span> Create event
      </button>,
      headerActions,
    )}
    {viewing && <EventDetails key={viewing.event.event_id} event={listedEvent ?? viewing.event}
      attendanceOnly={viewing.attendanceOnly} organizationId={club.organization_id}
      identifierLabel={club.matching_method === "external_id" ? club.member_identifier_label : "External member ID"}
      onAttendanceChanged={() => { invalidateDashboard("attendance", "engagement", "memberCount"); setAttempt(value => value + 1); }}
      onManageCheckIn={checkInEvent && canManageCheckIn(checkInEvent) ? () => {
        setViewing(null);
        openCheckIn(checkInEvent.event_id);
      } : undefined}
      onClose={() => setViewing(null)} />}
    <section className="events-card" aria-label="Event list">
      <div className="events-list-controls">
        <div className="events-periods" role="group" aria-label="Event time period"
          aria-busy={loading && !yearError && countSnapshot?.key !== countKey}>
          {(["upcoming", "past"] as const).map(option => (
            <button key={option} type="button" aria-pressed={period === option}
              onClick={() => {
                if (period === option) return;
                pendingResultsAnimation.current = true;
                setPeriod(option);
                setOffset(0);
              }}>
              {option === "upcoming" ? "Upcoming" : "Past"}
              {counts?.[option] !== undefined && <span className="events-period-count">{counts[option]}</span>}
            </button>
          ))}
        </div>
        <label className="events-archive-filter"><input type="checkbox" checked={showArchived} onChange={e => {
          pendingResultsAnimation.current = true;
          setShowArchived(e.target.checked);
          setOffset(0);
        }} /> Show archived</label>
      </div>

      <div className="events-filters">
        <label className="events-search">
          <span className="events-sr-only">Search events</span>
          <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none"
            stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4 4" />
          </svg>
          <input type="search" placeholder="Search events" value={search} maxLength={100}
            onChange={event => {
              if (event.target.value.trim() !== term) pendingResultsAnimation.current = true;
              setSearch(event.target.value);
              setOffset(0);
            }} />
        </label>
        <label className="events-semester">
          <span className="events-sr-only">Semester</span>
          <select value={season} disabled={academicYear === undefined}
            onChange={event => {
              pendingResultsAnimation.current = true;
              setSeason(event.target.value);
              setOffset(0);
            }}>
            <option value="all">All terms</option>
            {academicYear !== undefined && <>
              <option value="fall">Fall {academicYear}</option>
              <option value="spring">Spring {academicYear + 1}</option>
            </>}
          </select>
          <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none"
            stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="m6 9 6 6 6-6" />
          </svg>
        </label>
      </div>

      {(adding || editing) && <EventForm key={editing?.event_id ?? "new"} event={editing ?? undefined} organizationId={club.organization_id} onCancel={closeForm} onSaved={() => { invalidateDashboard("events", "upcoming", "attendance", "engagement"); const wasEditing = !!editing; closeForm(); setAttempt(n => n + 1); setNotice(wasEditing ? "Event updated." : "Event added."); }} />}
      {notice && <p className="event-notice event-success" role="status">{notice}</p>}
      {actionError && <p className="event-notice event-error" role="alert">{actionError}</p>}
      <div ref={resultsRef} aria-busy={loading && !yearError}>
        {yearError ? <div className="event-empty">
          <p role="alert">Couldn’t load the club’s academic year.</p>
          <button type="button" onClick={() => { setYearError(false); setYearAttempt(value => value + 1); }}>Retry</button>
        </div> : loading ? <p className="event-empty" role="status">Loading events…</p>
          : current?.error ? <div className="event-empty"><p role="alert">{current.error}</p><button type="button" onClick={() => setAttempt(n => n + 1)}>Retry</button></div>
          : data && data.total === 0 ? <div className="event-empty"><div className="event-empty-icon" aria-hidden="true">▦</div><h3>{period === "upcoming" ? "No upcoming events" : "No past events"}</h3>{(term || season !== "all") && <p>Try a different search or semester.</p>}</div>
          : data && <>
            <ul className="event-list">
              {data.items.map(event => {
                const status = eventDateStatus(event, now);
                const starts = new Date(event.starts_at);
                const hasEnded = Date.parse(event.ends_at ?? event.starts_at) <= now;
                const inProgress = event.status === "scheduled" && !event.archived_at
                  && starts.getTime() <= now && !hasEnded;
                return <li className="event-list-row" key={event.event_id} data-event-id={event.event_id}>
                  <time className="event-date-tile" dateTime={event.starts_at}
                    aria-label={starts.toLocaleDateString(undefined, { dateStyle: "long", timeZone: EVENT_TIME_ZONE })}>
                    <span aria-hidden="true">{starts.toLocaleDateString(undefined, { month: "short", timeZone: EVENT_TIME_ZONE })}</span>
                    <strong aria-hidden="true">{starts.toLocaleDateString(undefined, { day: "numeric", timeZone: EVENT_TIME_ZONE })}</strong>
                  </time>
                  <div className="event-row-details">
                    <div className="event-row-title">
                      <button type="button" className="event-title-link" onClick={() => setViewing({ event })}>{event.event_name}</button>
                      {event.event_type && <span className="event-row-type">{event.event_type}</span>}
                    </div>
                    <div className="event-row-metadata">
                      <time dateTime={event.starts_at}>
                        <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none"
                          stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" />
                        </svg>
                        {formatEventTime(event)}
                      </time>
                      <span>
                        <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none"
                          stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M20 10c0 6-8 11-8 11S4 16 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" />
                        </svg>
                        {event.location?.trim() || "Location not set"}
                      </span>
                    </div>
                  </div>
                  <div className="event-row-actions">
                    {(event.check_in_open || inProgress || status === "Cancelled" || status === "Archived") && <div className="event-status-badges">
                      <span className={`event-badge ${event.check_in_open ? "open" : status.toLowerCase()}`}>
                        {event.check_in_open ? "Check-in open" : inProgress ? "In progress" : status}
                      </span>
                    </div>}
                    {hasEnded ? (
                      <button type="button" className="event-row-action-link" aria-label={`View attendance for ${event.event_name}`}
                        onClick={() => setViewing({ event, attendanceOnly: true })}>View attendance</button>
                    ) : canManageCheckIn(event) && (
                      <button type="button" className="event-row-action-link" data-manage-check-in aria-label={`Manage check-in for ${event.event_name}`}
                        onClick={() => openCheckIn(event.event_id)}>Manage check-in</button>
                    )}
                    <EventRowActions event={event} disabled={!!busyId || adding || !!editing}
                      onEdit={() => { setAdding(false); setEditing(event); setNotice(""); }}
                      onCheckIn={hasEnded ? () => openCheckIn(event.event_id) : undefined}
                      onArchive={() => { void removeEvent(event, false); }}
                      onDelete={() => { void removeEvent(event, true); }} />
                  </div>
                </li>;
              })}
            </ul>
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
    <section className="events-card events-calendar-card" aria-labelledby="events-calendar-heading">
      <h2 id="events-calendar-heading">Calendar</h2>
      {academicYear !== undefined && semester ? (
        <EventCalendar key={semester} organizationId={club.organization_id} academicYear={academicYear}
          semester={semester} includeArchived={showArchived} revision={attempt}
          onEvent={event => setViewing({ event })} />
      ) : <p className="event-empty" role="status">{yearError ? "Calendar unavailable until the club’s academic year loads." : "Loading calendar…"}</p>}
    </section>
    <EventAttendanceChart clubId={club.organization_id} revision={attempt}
      onAttendance={event => setViewing({ event, attendanceOnly: true })} />
    <div className="events-scroll-footer">
      <a ref={bottomLink} href="#events-page-title" aria-label="Scroll to top"
        className={`events-scroll-top${atBottom ? " is-visible" : ""}`}
        onClick={event => {
          if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
          const title = document.getElementById("events-page-title");
          if (!title) return;
          event.preventDefault();
          title.focus({ preventScroll: true });
          const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth";
          const view = pageRef.current?.closest<HTMLElement>(".dashboard-view");
          if (view && getComputedStyle(view).overflowY === "auto") view.scrollTo({ top: 0, behavior });
          else title.scrollIntoView({ block: "start", behavior });
        }}><span aria-hidden="true">↑</span></a>
    </div>
  </div>;
}
