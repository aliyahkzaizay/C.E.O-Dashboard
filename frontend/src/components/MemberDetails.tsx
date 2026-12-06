import { useEffect, useId, useRef, useState } from "react";
import { getMemberAttendance, type MemberAttendanceReport } from "../lib/attendanceAnalytics";
import { getMember } from "../lib/members";
import type { ClassYear, Member } from "../lib/members";
import "./MemberDetails.css";

const years: Record<ClassYear, string> = { first_year: "First year", sophomore: "Sophomore", junior: "Junior", senior: "Senior", graduate: "Graduate", other: "Other" };
type Props = { organizationId: string; memberId: string; identifierLabel: string; onClose: () => void; onEdit: (member: Member) => void };

function AttendanceIcon({ chart = false }: { chart?: boolean }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{chart ? <><path d="M4 4v16h16" /><path d="M8 15v-4m5 4V7m5 8v-6" /></> : <><rect x="4" y="5" width="16" height="15" rx="3" /><path d="M8 3v4m8-4v4M4 10h16m-11 5h2" /></>}</svg>;
}

function MemberAttendance({ organizationId, memberId }: { organizationId: string; memberId: string }) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ attempt: number } & ({ report: MemberAttendanceReport } | { error: string })>();
  const current = result?.attempt === attempt ? result : undefined;

  useEffect(() => {
    const controller = new AbortController();
    void getMemberAttendance(organizationId, memberId, controller.signal).then(report => {
      if (!controller.signal.aborted) setResult({ attempt, report });
    }).catch(error => {
      if (!controller.signal.aborted) setResult({
        attempt, error: error instanceof Error ? error.message : "Couldn’t load member attendance.",
      });
    });
    return () => controller.abort();
  }, [organizationId, memberId, attempt]);

  if (!current) return <p role="status">Loading attendance…</p>;
  if ("error" in current) return <div><p role="alert">{current.error}</p><button type="button" onClick={() => setAttempt(value => value + 1)}>Retry attendance</button></div>;
  const report = current.report;
  return (
    <>
      <section className="member-details-attendance" aria-label="Attendance summary">
        <h3>Attendance · Last 6 months</h3>
        <div className="member-attendance-summary">
          <div className="member-attendance-stat"><span className="member-stat-icon"><AttendanceIcon /></span><span>Events attended</span><strong>{report.attended_events} / {report.eligible_events}</strong></div>
          <div className="member-attendance-stat"><span className="member-stat-icon"><AttendanceIcon chart /></span><span>Attendance rate</span><strong>{report.percentage === null ? "—" : `${report.percentage}%`}</strong></div>
        </div>
        {report.percentage === null && <p>No eligible events in this period.</p>}
      </section>
      <section className="member-details-history" aria-label="Attendance history">
        <h3>Attendance history</h3>
        {report.history.length === 0 ? <p>No recorded attendance in this period.</p> : (
          <table><thead><tr><th scope="col">Event name</th><th scope="col">Event date</th></tr></thead>
            <tbody>{report.history.map(event => (
              <tr key={event.event_id}><td>{event.event_name}</td><td>
                <time dateTime={event.starts_at}>{new Date(event.starts_at).toLocaleDateString(undefined, {
                  month: "short", day: "numeric", year: "numeric", timeZone: report.timezone,
                })}</time>
              </td></tr>
            ))}</tbody>
          </table>
        )}
      </section>
    </>
  );
}

/** A modal drawer keeps roster context while native dialog handles focus and Escape. */
export default function MemberDetails({ organizationId, memberId, identifierLabel, onClose, onEdit }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ attempt: number; member?: Member; error?: string } | null>(null);
  const current = result?.attempt === attempt ? result : null;
  useEffect(() => {
    const element = dialog.current!;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const overflow = document.body.style.overflow;
    element.showModal();
    document.body.style.overflow = "hidden";
    return () => { element.close(); document.body.style.overflow = overflow; if (previous?.isConnected) previous.focus(); };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    void getMember(organizationId, memberId, controller.signal).then(member => {
      if (active) setResult({ attempt, member });
    }).catch(error => {
      if (active) setResult({ attempt, error: error instanceof Error ? error.message : "Unable to load member details." });
    });
    return () => { active = false; controller.abort(); };
  }, [organizationId, memberId, attempt]);
  const member = current?.member;
  return <dialog ref={dialog} className="member-details" aria-labelledby={title} onKeyDown={event => {
      if (event.key !== "Tab") return;
      const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
      const first = buttons[0], last = buttons[buttons.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }} onCancel={event => { event.preventDefault(); onClose(); }} onClick={event => { if (event.target === event.currentTarget) { const rect = event.currentTarget.getBoundingClientRect(); if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) onClose(); } }}>
    <div className="member-details-content">
      <header><div><h2 id={title}>{member?.name ?? "Member profile"}</h2></div><button type="button" autoFocus aria-label="Close member details" onClick={onClose}>×</button></header>
      {!current && <p role="status">Loading member details…</p>}
      {current?.error && <div><p role="alert">{current.error}</p><button type="button" onClick={() => setAttempt(n => n + 1)}>Retry</button></div>}
      {member && <>
        <div className="member-details-toolbar"><button className="member-primary" type="button" onClick={() => onEdit(member)}>Edit</button></div>
        <section aria-label="Member information"><dl>
          <div><dt>Email</dt><dd>{member.email ?? "Not provided"}</dd></div>
          <div><dt>{identifierLabel}</dt><dd>{member.external_member_id ?? "Not provided"}</dd></div>
          <div><dt>Date joined</dt><dd>{member.date_joined ? new Date(`${member.date_joined}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "Not provided"}</dd></div>
          <div><dt>Class year</dt><dd>{member.class_year ? years[member.class_year] : "Not provided"}</dd></div>
        </dl></section>
        <MemberAttendance key={memberId} organizationId={organizationId} memberId={memberId} />
      </>}
    </div>
  </dialog>;
}
