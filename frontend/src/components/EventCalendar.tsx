import { useEffect, useState } from "react";
import { listEvents, type CeoEvent } from "../lib/events";
import { EVENT_TIME_ZONE, formatEventTime } from "../lib/eventTime";

const monthFormat = new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric", timeZone: "UTC" });
const dayFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "full", timeZone: "UTC" });
const easternDate = new Intl.DateTimeFormat("en-US", { timeZone: EVENT_TIME_ZONE, year: "numeric", month: "numeric", day: "numeric" });
const week = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function eventDate(date: Date) {
  const parts = easternDate.formatToParts(date);
  const part = (type: string) => Number(parts.find(item => item.type === type)?.value);
  return { month: part("year") * 12 + part("month") - 1, day: part("day") };
}

export default function EventCalendar({ organizationId, academicYear, semester, includeArchived, revision, onEvent }: {
  organizationId: string;
  academicYear: number;
  semester: string;
  includeArchived: boolean;
  revision: number;
  onEvent: (event: CeoEvent) => void;
}) {
  const spring = semester.startsWith("spring");
  const first = academicYear * 12 + (spring ? 12 : 7);
  const last = academicYear * 12 + (spring ? 16 : semester.startsWith("fall") ? 11 : 18);
  const today = eventDate(new Date());
  const [month, setMonth] = useState(() => Math.min(last, Math.max(first, today.month)));
  const [day, setDay] = useState(() => today.month >= first && today.month <= last ? today.day : 1);
  const [attempt, setAttempt] = useState(0);
  const year = Math.floor(month / 12);
  const monthIndex = month % 12;
  const monthKey = `${year}-${String(monthIndex + 1).padStart(2, "0")}`;
  const requestKey = JSON.stringify([organizationId, semester, monthKey, includeArchived, revision, attempt]);
  const [result, setResult] = useState<{ key: string; events: CeoEvent[] } | { key: string; error: string }>();
  const current = result?.key === requestKey ? result : undefined;

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const events: CeoEvent[] = [];
        let total: number;
        do {
          const page = await listEvents(organizationId, events.length, controller.signal, includeArchived, 100, false,
            { semester, month: monthKey });
          total = page.total;
          if (!page.items.length) break;
          events.push(...page.items);
        } while (events.length < total);
        if (!controller.signal.aborted) setResult({ key: requestKey, events });
      } catch (error) {
        if (!controller.signal.aborted) setResult({ key: requestKey, error: error instanceof Error ? error.message : "Couldn’t load calendar events." });
      }
    }
    void load();
    return () => controller.abort();
  }, [organizationId, semester, includeArchived, monthKey, requestKey]);

  const eventsByDay = new Map<number, CeoEvent[]>();
  if (current && "events" in current) {
    for (const event of current.events) {
      const date = eventDate(new Date(event.starts_at));
      if (date.month !== month) continue;
      const events = eventsByDay.get(date.day) ?? [];
      events.push(event);
      eventsByDay.set(date.day, events);
    }
  }
  const firstDate = new Date(Date.UTC(year, monthIndex, 1));
  const dayCount = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const selectedEvents = eventsByDay.get(day) ?? [];

  function moveMonth(direction: number) {
    setMonth(value => value + direction);
    setDay(1);
  }

  return (
    <section className="event-calendar" aria-label="Club events calendar">
      <div className="event-calendar-heading">
        <h3 aria-live="polite">{monthFormat.format(firstDate)}</h3>
        <div>
          <button type="button" disabled={month === first} aria-label="Previous month" onClick={() => moveMonth(-1)}>‹</button>
          <button type="button" disabled={month === last} aria-label="Next month" onClick={() => moveMonth(1)}>›</button>
        </div>
      </div>
      <div className="event-calendar-grid">
        {week.map(label => <span key={label} aria-hidden="true">{label}</span>)}
        {Array.from({ length: firstDate.getUTCDay() }, (_, index) => <span key={`empty-${index}`} aria-hidden="true" />)}
        {Array.from({ length: dayCount }, (_, index) => {
          const date = index + 1;
          const count = eventsByDay.get(date)?.length ?? 0;
          return <button key={date} type="button" aria-pressed={day === date}
            aria-current={today.month === month && today.day === date ? "date" : undefined}
            aria-label={`${dayFormat.format(new Date(Date.UTC(year, monthIndex, date)))}${count ? `, ${count} ${count === 1 ? "event" : "events"}` : ""}`}
            onClick={() => setDay(date)}>
            {date}{count > 0 && <span className="event-calendar-marker" aria-hidden="true" />}
          </button>;
        })}
      </div>
      <div className="event-calendar-agenda" aria-busy={!current}>
        <h4>{dayFormat.format(new Date(Date.UTC(year, monthIndex, day)))}</h4>
        {!current ? <p role="status">Loading events…</p>
          : "error" in current ? <>
            <p role="alert">{current.error}</p>
            <button type="button" onClick={() => setAttempt(value => value + 1)}>Retry</button>
          </> : selectedEvents.length ? (
            <ul className="event-list">
              {selectedEvents.map(event => <li key={event.event_id}>
                <button type="button" onClick={() => onEvent(event)}>
                  <strong>{event.event_name}</strong>
                  <span>{formatEventTime(event)}{event.location && ` · ${event.location}`}
                    {event.archived_at ? " · Archived" : event.status === "cancelled" ? " · Cancelled" : ""}</span>
                </button>
              </li>)}
            </ul>
          ) : <p>No events scheduled for this day.</p>}
      </div>
    </section>
  );
}
