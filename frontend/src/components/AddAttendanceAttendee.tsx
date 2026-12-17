import { useId, useState } from "react";
import type { AttendanceAction } from "../lib/officerAttendance";
import MemberForm from "./MemberForm";

export default function AddAttendanceAttendee({ organizationId, identifierLabel, headingId, onClose, onSave, busy, error, onClearError }: {
  organizationId: string;
  identifierLabel: string;
  headingId: string;
  onClose: () => void;
  onSave: (action: AttendanceAction) => Promise<void>;
  busy: boolean;
  error: string;
  onClearError: () => void;
}) {
  const choiceId = useId();
  const formId = useId();
  const [guestRequestId] = useState(() => crypto.randomUUID());
  const [memberRequestId] = useState(() => crypto.randomUUID());
  const [kind, setKind] = useState<"guest" | "member">("guest");

  return (
    <>
      <div className="event-attendance-body event-attendance-add">
        <button type="button" className="event-attendance-back" autoFocus disabled={busy} onClick={onClose}>← Back to attendance</button>
        <h3 id={headingId}>Add attendee</h3>
        <p>Choose how you’d like to add this person.</p>
      <fieldset className="event-attendance-types" disabled={busy}>
        <legend className="event-attendance-sr-only">Attendee type</legend>
        <div>
          <label>
            <input name={choiceId} type="radio" checked={kind === "guest"} onChange={() => { setKind("guest"); onClearError(); }} />
            <span><strong>Guest for this event</strong><small>Check in without joining the club roster.</small></span>
          </label>
          <label>
            <input name={choiceId} type="radio" checked={kind === "member"} onChange={() => { setKind("member"); onClearError(); }} />
            <span><strong>New club member</strong><small>Create a roster profile and check them in.</small></span>
          </label>
        </div>
      </fieldset>

      {kind === "guest" ? (
        <form id={formId} className="member-form" onSubmit={event => {
          event.preventDefault();
          const name = String(new FormData(event.currentTarget).get("name") ?? "").trim();
          void onSave({ type: "guest", id: guestRequestId, details: { name } });
        }}>
          <label>Guest name<input name="name" placeholder="Enter full name" maxLength={254} disabled={busy} required /></label>
        </form>
      ) : (
        <MemberForm organizationId={organizationId} identifierLabel={identifierLabel}
          formId={formId} onSaved={onClose} onCancel={onClose}
          onCreate={details => onSave({ type: "new_member", id: memberRequestId, details })} />
      )}
        {error && <p role="alert">{error}</p>}
      </div>
      <footer className="event-attendance-footer event-attendance-add-footer">
        <span>{kind === "guest" ? "Attendance for this event only." : "Adds a roster profile and checks them in."}</span>
        <button type="submit" form={formId} className="event-attendance-primary" disabled={busy}>
          {busy ? "Saving…" : kind === "guest" ? "Add guest" : "Add club member"}
        </button>
      </footer>
    </>
  );
}
