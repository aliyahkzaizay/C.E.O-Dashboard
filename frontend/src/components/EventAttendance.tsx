import { useEffect, useId, useState } from "react";
import { getSupabase } from "../lib/supabase";
import "./EventAttendance.css";

const PAGE_SIZE = 25;

type Attendee = {
  attendance_id: string;
  check_in_time: string;
  member: { name: string } | null;
};

type Result = { page: number; attempt: number } & (
  { rows: Attendee[]; count: number } | { error: true }
);

/** Reads confirmed attendance through the signed-in officer's database policy. */
export default function EventAttendance({ organizationId, eventId }: {
  organizationId: string;
  eventId: string;
}) {
  const heading = useId();
  const [page, setPage] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Result>();
  const current = result?.page === page && result.attempt === attempt ? result : undefined;

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const { data, count, error } = await getSupabase().from("attendance")
          .select("attendance_id, check_in_time, member:members!attendance_member_same_club(name)", { count: "exact" })
          .eq("organization_id", organizationId)
          .eq("event_id", eventId)
          .is("voided_at", null)
          .order("check_in_time")
          .order("attendance_id")
          .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1)
          .abortSignal(controller.signal)
          .returns<Attendee[]>();
        if (error || data === null || count === null) throw new Error("Attendance unavailable");
        if (!controller.signal.aborted) setResult({ page, attempt, rows: data, count });
      } catch {
        if (!controller.signal.aborted) setResult({ page, attempt, error: true });
      }
    }
    void load();
    return () => controller.abort();
  }, [organizationId, eventId, page, attempt]);

  function refresh() {
    setPage(0);
    setAttempt(value => value + 1);
  }

  return (
    <section className="event-attendance" aria-labelledby={heading}>
      <div className="event-attendance-heading">
        <h3 id={heading}>Attendance</h3>
        <button type="button" onClick={refresh} disabled={!current}>Refresh attendance</button>
      </div>
      {!current ? <p role="status">Loading attendance…</p>
        : "error" in current ? <p role="alert">Couldn’t load attendance. Try refreshing.</p>
        : <>
          <p role="status">{current.count} {current.count === 1 ? "member" : "members"} checked in</p>
          {current.rows.length ? (
            <ul className="event-attendance-list">
              {current.rows.map(row => (
                <li key={row.attendance_id}>
                  <strong>{row.member?.name ?? "Name unavailable"}</strong>
                  <time dateTime={row.check_in_time}>{new Date(row.check_in_time).toLocaleString(undefined, {
                    month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
                  })}</time>
                </li>
              ))}
            </ul>
          ) : current.count === 0 && <p>No check-ins yet.</p>}
          {(page > 0 || current.count > PAGE_SIZE) && (
            <div className="event-attendance-pagination">
              <button type="button" disabled={page === 0} onClick={() => setPage(value => value - 1)}>Previous</button>
              <button type="button" disabled={(page + 1) * PAGE_SIZE >= current.count} onClick={() => setPage(value => value + 1)}>Next</button>
            </div>
          )}
        </>}
    </section>
  );
}
