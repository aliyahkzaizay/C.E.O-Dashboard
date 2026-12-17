import { useEffect, useId, useState } from "react";
import { listMembers, type MemberPage } from "../lib/members";
import { getSupabase } from "../lib/supabase";

const PAGE_SIZE = 25;

export default function AttendanceRoster({ organizationId, eventId, revision, onMark, busy }: {
  organizationId: string;
  eventId: string;
  revision: number;
  onMark: (id: string) => Promise<boolean>;
  busy: boolean;
}) {
  const searchId = useId();
  const [search, setSearch] = useState("");
  const [offset, setOffset] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const request = JSON.stringify([organizationId, eventId, search, offset, attempt]);
  const [result, setResult] = useState<{ request: string; page?: MemberPage; present?: Set<string> }>();
  const current = result?.request === request ? result : undefined;

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const page = await listMembers(organizationId, offset, controller.signal, search, PAGE_SIZE);
        const present = new Set<string>();
        if (page.items.length) {
          const { data, error } = await getSupabase().from("attendance")
            .select("member_id")
            .eq("organization_id", organizationId)
            .eq("event_id", eventId)
            .is("voided_at", null)
            .in("member_id", page.items.map(member => member.member_id))
            .abortSignal(controller.signal);
          if (error) throw error;
          for (const row of data) present.add(row.member_id);
        }
        if (!controller.signal.aborted) setResult({ request, page, present });
      } catch {
        if (!controller.signal.aborted) setResult(previous => previous?.request === request && previous.page ? previous : { request });
      }
    }
    const timer = window.setTimeout(() => void load(), 200);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [organizationId, eventId, offset, search, request, revision]);

  return (
    <div className="event-attendance-roster">
      <p>Find a roster member to check them in.</p>
      <div className="event-attendance-roster-search">
      <label className="event-attendance-sr-only" htmlFor={searchId}>Search club roster</label>
      <span className="event-attendance-search-icon" aria-hidden="true" />
      <input id={searchId} type="search" placeholder="Search by name" value={search} onChange={event => {
        setSearch(event.target.value);
        setOffset(0);
      }} />
      </div>
      <div className="event-attendance-roster-results">
      <div className="event-attendance-roster-label">Club roster</div>
      {!current ? <p role="status">Loading roster…</p>
        : !current.page ? <>
          <p role="alert">Couldn’t load the roster or attendance status.</p>
          <button type="button" onClick={() => setAttempt(value => value + 1)}>Retry</button>
        </> : <>
          {current.page.items.length ? (
            <ul className="event-attendance-list">
              {current.page.items.map(member => (
                <li key={member.member_id}>
                  <strong className="event-attendance-person">
                    <span className="event-attendance-initials" aria-hidden="true">
                      {member.name.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join("").toUpperCase() || "?"}
                    </span>
                    {member.name}
                  </strong>
                  {current.present?.has(member.member_id)
                    ? <span className="event-attendance-present">Present</span>
                    : <button type="button" disabled={busy} aria-label={`Mark ${member.name} present`}
                        onClick={async () => {
                          if (await onMark(member.member_id)) {
                            setResult(previous => previous?.request === request && previous.present
                              ? { ...previous, present: new Set([...previous.present, member.member_id]) }
                              : previous);
                          }
                        }}>Mark present</button>}
                </li>
              ))}
            </ul>
          ) : <p role="status">No matching roster members.</p>}
          {(offset > 0 || current.page.total > PAGE_SIZE) && (
            <div className="event-attendance-pagination">
              <button type="button" disabled={offset === 0}
                onClick={() => setOffset(value => value - PAGE_SIZE)}>Previous roster page</button>
              <button type="button" disabled={offset + PAGE_SIZE >= current.page.total}
                onClick={() => setOffset(value => value + PAGE_SIZE)}>Next roster page</button>
            </div>
          )}
        </>}
      </div>
    </div>
  );
}
