import { useEffect, useId, useState } from "react";
import { getAttendanceReport, type AttendanceReport } from "../lib/attendanceAnalytics";

const EVENTS_PER_PAGE = 8;

function formatPeriod(start: string, endExclusive: string) {
  const first = new Date(`${start}T00:00:00Z`);
  const last = new Date(`${endExclusive}T00:00:00Z`);
  last.setUTCDate(last.getUTCDate() - 1);
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).formatRange(first, last);
}

export default function EventAttendanceChart({ clubId, revision, onAttendance }: {
  clubId: string;
  revision: number;
  onAttendance: (event: AttendanceReport["events"][number]) => void;
}) {
  const heading = useId();
  const [page, setPage] = useState(0);
  const [retry, setRetry] = useState(0);
  const key = `${clubId}:${revision}:${retry}`;
  const [result, setResult] = useState<{ key: string } & ({ report: AttendanceReport } | { error: string })>();
  const current = result?.key === key ? result : undefined;
  const report = current && "report" in current ? current.report : undefined;
  const events = report?.events.toSorted((a, b) =>
    Date.parse(b.starts_at) - Date.parse(a.starts_at) || a.event_id.localeCompare(b.event_id),
  ) ?? [];
  const lastPage = Math.max(0, Math.ceil(events.length / EVENTS_PER_PAGE) - 1);
  const currentPage = Math.min(page, lastPage);
  const offset = currentPage * EVENTS_PER_PAGE;
  const visible = events.slice(offset, offset + EVENTS_PER_PAGE).reverse();
  const totalCheckIns = events.reduce((total, event) => total + event.attendees, 0);
  const maximum = events.reduce((largest, event) => Math.max(largest, event.attendees), 1);

  useEffect(() => {
    const controller = new AbortController();
    void getAttendanceReport(clubId, controller.signal).then(report => {
      if (!controller.signal.aborted) setResult({ key, report });
    }).catch(error => {
      if (!controller.signal.aborted) setResult({
        key, error: error instanceof Error ? error.message : "Couldn’t load event attendance.",
      });
    });
    return () => controller.abort();
  }, [clubId, key]);

  return (
    <section className="events-card event-attendance-chart" aria-labelledby={heading}>
      <div className="events-heading">
        <div>
          <h2 id={heading}>Attendance by event</h2>
          {report && <p>{formatPeriod(report.start, report.end_exclusive)}</p>}
        </div>
        {events.length > 0 && (
          <div className="event-attendance-chart-pages" role="group" aria-label="Attendance chart pages">
            {currentPage > 0 && <button type="button" onClick={() => setPage(currentPage - 1)}>← Previous</button>}
            <button type="button" disabled={currentPage === lastPage} onClick={() => setPage(currentPage + 1)}>Next →</button>
          </div>
        )}
      </div>
      {report && <dl className="event-attendance-totals">
        <div><dt>Total check-ins</dt><dd>{totalCheckIns.toLocaleString()}</dd></div>
        <div><dt>Events counted</dt><dd>{events.length.toLocaleString()}</dd></div>
      </dl>}
      {!current ? <p role="status">Loading attendance…</p>
        : "error" in current ? <div>
          <p role="alert">{current.error}</p>
          <button type="button" onClick={() => setRetry(value => value + 1)}>Retry attendance</button>
        </div>
        : !events.length ? <p>No past events in this period.</p>
        : <>
          <div className="event-attendance-chart-scroll">
            <ol className="event-attendance-chart-bars" key={currentPage}>
              {visible.map(event => {
                const date = new Date(event.starts_at).toLocaleDateString(undefined, {
                  month: "short", day: "numeric", timeZone: report?.timezone,
                });
                const label = `${event.event_name}, ${date}, ${event.attendees} ${event.attendees === 1 ? "attendee" : "attendees"}`;
                return (
                  <li key={event.event_id}>
                    <button className="event-attendance-chart-button" type="button" title={label}
                      aria-label={`View attendance for ${label}`} onClick={() => onAttendance(event)}>
                      <span className="event-attendance-chart-plot" aria-hidden="true">
                        <span className="event-attendance-chart-count">{event.attendees}</span>
                        <span className="event-attendance-chart-bar" style={{ height: `${event.attendees / maximum * 100}%` }} />
                      </span>
                      <span className="event-attendance-chart-name">{event.event_name}</span>
                      <time dateTime={event.starts_at}>{date}</time>
                    </button>
                  </li>
                );
              })}
            </ol>
          </div>
          <p className="event-attendance-chart-range" role="status">
            {currentPage === 0 ? "Most recent events" : "Earlier events"} · {offset + 1}–{offset + visible.length} of {events.length}
          </p>
        </>}
    </section>
  );
}
