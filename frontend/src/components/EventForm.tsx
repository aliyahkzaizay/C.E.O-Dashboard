import { useId, useRef, useState } from "react";
import type { FormEvent } from "react";
import { createEvent, updateEvent } from "../lib/events";
import type { CeoEvent, EventRepeat } from "../lib/events";

const DAY_MS = 86_400_000;
const TIME_STEP_SECONDS = 5 * 60;
const MAX_PREVIEW_MEETINGS = 60;
const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const previewDate = new Intl.DateTimeFormat(undefined, {
  month: "short", day: "numeric", timeZone: "UTC",
});
const previewDateWithYear = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const previewWeekday = new Intl.DateTimeFormat(undefined, { weekday: "long", timeZone: "UTC" });

type Repeat = "none" | "weekly" | "monthly" | "annually" | "custom";
type RepeatEnding = "on" | "never" | "after";
type CustomRepeat = { weeks: string; weekdays: number[]; ending: RepeatEnding; until: string; count: string };

const monthDay = new Intl.DateTimeFormat(undefined, { month: "long", day: "numeric", timeZone: "UTC" });
const PRESET_PREVIEW_COUNT = 3;
const ordinalRules = new Intl.PluralRules("en", { type: "ordinal" });
const ordinalSuffix = { one: "st", two: "nd", few: "rd", other: "th", zero: "th", many: "th" };

function openCreateDialog(dialog: HTMLDialogElement | null) {
  if (dialog && !dialog.open) dialog.showModal();
}

function repeatPreview(startDate: string, repeat: Repeat, custom: CustomRepeat | null) {
  if (!startDate) return { message: "Choose a start date to preview meetings." };
  const firstDay = Date.parse(`${startDate}T00:00:00Z`);
  const meetingDays: number[] = [];
  if (repeat === "custom") {
    if (!custom) return { message: "Choose a custom repeat schedule." };
    const weeks = Number(custom.weeks);
    if (!Number.isInteger(weeks) || weeks < 1 || weeks > 52) return { message: "Enter a repeat interval from 1 to 52 weeks." };
    const count = custom.ending === "after" ? Number(custom.count) : PRESET_PREVIEW_COUNT;
    if (custom.ending === "after" && (!Number.isInteger(count) || count < 1 || count > MAX_PREVIEW_MEETINGS)) {
      return { message: `Enter a number of occurrences from 1 to ${MAX_PREVIEW_MEETINGS}.` };
    }
    const lastDay = custom.ending === "on" ? Date.parse(`${custom.until}T00:00:00Z`)
      : firstDay + weeks * 7 * count * DAY_MS;
    if (!(lastDay >= firstDay)) return { message: "Choose a final repeat date on or after the first meeting." };
    if (lastDay > firstDay + 52 * 7 * MAX_PREVIEW_MEETINGS * DAY_MS) {
      return { message: "Choose a final date closer to the first meeting." };
    }
    const firstWeekday = (new Date(firstDay).getUTCDay() + 6) % 7;
    const firstWeek = firstDay - firstWeekday * DAY_MS;
    weeksLoop: for (let week = firstWeek; week <= lastDay; week += weeks * 7 * DAY_MS) {
      for (const day of custom.weekdays) {
        const date = week + day * DAY_MS;
        if (date < firstDay || date > lastDay) continue;
        meetingDays.push(date);
        if (custom.ending !== "on" && meetingDays.length === count) break weeksLoop;
        if (meetingDays.length > MAX_PREVIEW_MEETINGS) return { message: `Choose an earlier final date for up to ${MAX_PREVIEW_MEETINGS} meetings.` };
      }
    }
    if (!meetingDays.length) return { message: "No meetings fall on those weekdays before the final date." };
  } else if (repeat === "weekly") {
    for (let index = 0; index < PRESET_PREVIEW_COUNT; index++) meetingDays.push(firstDay + index * 7 * DAY_MS);
  } else {
    const first = new Date(firstDay);
    const day = first.getUTCDate();
    const step = repeat === "monthly" ? 1 : 12;
    for (let offset = 0; meetingDays.length < PRESET_PREVIEW_COUNT; offset += step) {
      const occurrence = new Date(firstDay);
      occurrence.setUTCMonth(first.getUTCMonth() + offset, day);
      // A missing calendar date (such as February 31) has no occurrence.
      if (occurrence.getUTCDate() === day) meetingDays.push(occurrence.getTime());
    }
  }
  const year = new Date(firstDay).getUTCFullYear();
  const formatter = meetingDays.some(day => new Date(day).getUTCFullYear() !== year)
    ? previewDateWithYear : previewDate;
  return { meetings: meetingDays.map(day => formatter.format(day)) };
}

function customRepeatLabel(rule: CustomRepeat) {
  const days = new Intl.ListFormat("en", { type: "conjunction" }).format(rule.weekdays.map(day => WEEKDAYS[day]));
  const interval = Number(rule.weeks);
  const frequency = interval === 1 ? "Weekly" : `Every ${interval} weeks`;
  const schedule = `${frequency} on ${days}`;
  if (rule.ending === "after") return `${schedule}, ${rule.count} ${Number(rule.count) === 1 ? "time" : "times"}`;
  if (rule.ending === "on") return `${schedule}, through ${previewDateWithYear.format(Date.parse(`${rule.until}T00:00:00Z`))}`;
  return schedule;
}

/** ISO string -> value for <input type="datetime-local"> in local time. */
function toLocalInput(value: string | Date) {
  const d = new Date(value);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Collect event details, preserving entered values when saving fails. */
export default function EventForm({ event, organizationId, onCancel, onSaved }: { event?: CeoEvent; organizationId: string; onCancel: () => void; onSaved: () => void }) {
  const [defaultStart] = useState(() => {
    const now = new Date();
    const stepMs = TIME_STEP_SECONDS * 1000;
    return new Date(Math.ceil(now.getTime() / stepMs) * stepMs);
  });
  const [name, setName] = useState(event?.event_name ?? "");
  const [type, setType] = useState(event?.event_type ?? "");
  const [editStart, setEditStart] = useState(event ? toLocalInput(event.starts_at) : "");
  const [createStartDate, setCreateStartDate] = useState("");
  const [createStartTime, setCreateStartTime] = useState(() => toLocalInput(defaultStart).slice(11));
  const [endValue, setEndValue] = useState(() => {
    if (event) return event.ends_at ? toLocalInput(event.ends_at) : "";
    const hourLater = new Date(defaultStart);
    hourLater.setHours(hourLater.getHours() + 1);
    return toLocalInput(hourLater).slice(11);
  });
  const [repeat, setRepeat] = useState<Repeat>("none");
  const [customRepeat, setCustomRepeat] = useState<CustomRepeat | null>(null);
  const [customDraft, setCustomDraft] = useState<CustomRepeat>({
    weeks: "1", weekdays: [], ending: "on", until: "", count: "10",
  });
  const customDialog = useRef<HTMLDialogElement>(null);
  const createDialog = useRef<HTMLDialogElement>(null);
  const [location, setLocation] = useState(event?.location ?? "");
  const [description, setDescription] = useState(event?.description ?? "");
  const submitting = useRef(false);
  const seriesRequest = useRef<{ payload: string; id: string } | null>(null);
  const headingId = useId();
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const repeating = !event && repeat !== "none";
  const startsAt = event ? editStart : createStartDate && createStartTime ? `${createStartDate}T${createStartTime}` : "";
  const endsNextDay = !event && !!createStartTime && !!endValue && endValue < createStartTime;
  const endDate = createStartDate && endsNextDay
    ? new Date(Date.parse(`${createStartDate}T00:00:00Z`) + DAY_MS).toISOString().split("T")[0]
    : createStartDate;
  const endsAt = event ? endValue : endDate && endValue ? `${endDate}T${endValue}` : "";
  const startDate = event ? editStart.split("T")[0] : createStartDate;
  const startDay = new Date(`${startDate}T00:00:00Z`);
  const weekday = Number.isFinite(startDay.getTime()) ? previewWeekday.format(startDay) : "";
  const dayOfMonth = startDay.getUTCDate();
  const custom = repeat === "custom";
  const preview = repeating ? repeatPreview(startDate, repeat, customRepeat) : null;
  const meetings = preview?.meetings;

  function dismissForm() {
    createDialog.current?.close();
    onCancel();
  }

  function openCustomRepeat() {
    setCustomDraft(customRepeat ?? {
      weeks: "1", weekdays: weekday ? [(startDay.getUTCDay() + 6) % 7] : [],
      ending: "on", until: "", count: "10",
    });
    customDialog.current?.showModal();
  }

  function applyCustomRepeat(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!customDraft.weekdays.length) return;
    setCustomRepeat(customDraft);
    setRepeat("custom");
    customDialog.current?.close();
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (submitting.current) return;
    if (!name.trim() || !startsAt || !endsAt) { setError("Name, date, start time, and end time are required."); return; }
    const start = new Date(event && startsAt === toLocalInput(event.starts_at) ? event.starts_at : startsAt);
    const end = new Date(event?.ends_at && endsAt === toLocalInput(event.ends_at) ? event.ends_at : endsAt);
    if (!(end.getTime() > start.getTime())) {
      setError("End time must be after the start time.");
      return;
    }
    if (repeating && !meetings) {
      setError(preview?.message ?? "Check the repeat schedule.");
      return;
    }
    submitting.current = true;
    setSaving(true);
    setError("");
    try {
      const savedLocation = location.trim() || null;
      const values = {
        event_name: name.trim(),
        event_type: type.trim() || null,
        description: description.trim() || null,
        starts_at: start.toISOString(),
        ends_at: end.toISOString(),
        ...(savedLocation !== (event?.location ?? null) ? { location: savedLocation } : {}),
      };
      if (event) await updateEvent(organizationId, event.event_id, values);
      else if (repeat !== "none") {
        const rule: EventRepeat = { frequency: repeat, time_zone: timezone };
        if (repeat === "custom" && customRepeat) {
          rule.interval_weeks = Number(customRepeat.weeks);
          rule.weekdays = customRepeat.weekdays;
          if (customRepeat.ending === "on") rule.end_date = customRepeat.until;
          if (customRepeat.ending === "after") rule.occurrence_count = Number(customRepeat.count);
        }
        const payload = JSON.stringify({ ...values, repeat: rule });
        if (seriesRequest.current?.payload !== payload) {
          seriesRequest.current = { payload, id: crypto.randomUUID() };
        }
        await createEvent(organizationId, { ...values, repeat: rule, series_id: seriesRequest.current.id });
      }
      else await createEvent(organizationId, values);
      createDialog.current?.close();
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save event.");
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }

  const form = <form className="event-form" onSubmit={submit} aria-labelledby={headingId}>
    <div className="event-form-heading"><h3 id={headingId}>{event ? "Edit event" : "Create event"}</h3>
      {event && <p id={`${headingId}-timezone`}>Times are shown in {timezone}.</p>}
    </div>
    <fieldset disabled={saving}>
      <label className="event-field-wide">Event name<input value={name} maxLength={200} onChange={e => setName(e.target.value)} required autoFocus placeholder="e.g. Fall welcome meeting" /></label>
      {event ? <>
          <label>Start date &amp; time<input type="datetime-local" value={editStart} onChange={e => setEditStart(e.target.value)} required aria-describedby={`${headingId}-timezone`} /></label>
          <label>End date &amp; time<input type="datetime-local" value={endValue} onChange={e => setEndValue(e.target.value)} required aria-describedby={`${headingId}-timezone`} /></label>
        </> : <div className="event-field-wide event-time-fields">
          <label>Start date<input type="date" value={createStartDate} onChange={e => setCreateStartDate(e.target.value)} required /></label>
          <div role="group" aria-labelledby={`${headingId}-time`}>
            <span id={`${headingId}-time`} className="event-time-label">Time</span>
            <div className="event-time-range">
              <input type="time" step={TIME_STEP_SECONDS} aria-label="Start time" value={createStartTime} onChange={e => setCreateStartTime(e.target.value)} required aria-describedby={`${headingId}-timezone`} />
              <span aria-hidden="true">–</span>
              <input type="time" step={TIME_STEP_SECONDS} aria-label="End time" value={endValue} onChange={e => setEndValue(e.target.value)} required
                aria-describedby={endsNextDay ? `${headingId}-timezone ${headingId}-overnight` : `${headingId}-timezone`} />
            </div>
            <small className="event-timezone-note" id={`${headingId}-timezone`}>Times are shown in {timezone}.</small>
            {endsNextDay && <small id={`${headingId}-overnight`}>Ends the next day</small>}
          </div>
        </div>}
      {!event && <>
        <div className="event-repeat-field">
          <label>Repeats
            <span className="event-repeat-select">
              <select value={repeat} aria-describedby={preview || !weekday ? `${headingId}-repeat-help` : undefined} onChange={event => {
                const value = event.target.value as Repeat;
                if (value === "custom") openCustomRepeat();
                else setRepeat(value);
              }}>
                <option value="none">Does not repeat</option>
                <option value="weekly">{weekday ? `Weekly every ${weekday}` : "Weekly on the start weekday"}</option>
                <option value="monthly">{weekday ? `Monthly on the ${dayOfMonth}${ordinalSuffix[ordinalRules.select(dayOfMonth)]}` : "Monthly on the start day of the month"}</option>
                <option value="annually">{weekday ? `Annually on ${monthDay.format(startDay)}` : "Annually on the start month and day"}</option>
                <option value="custom">{custom && customRepeat ? customRepeatLabel(customRepeat) : "Custom repeat"}</option>
              </select>
              <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none"
                stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="m6 9 6 6 6-6" />
              </svg>
            </span>
          </label>
          {(preview || !weekday) && <p className="event-repeat-preview" id={`${headingId}-repeat-help`} role="status">
            {meetings ? meetings.slice(0, 3).join(", ") : preview?.message ?? "Choose a start date to see the exact repeat options."}
          </p>}
          {meetings && meetings.length > 3 && (
            <details className="event-repeat-preview">
              <summary>Show {meetings.length - 3} more {meetings.length === 4 ? "date" : "dates"}</summary>
              <p>{meetings.slice(3).join(", ")}</p>
            </details>
          )}
          {custom && <button className="event-repeat-edit" type="button" aria-haspopup="dialog" onClick={openCustomRepeat}>Edit custom repeat</button>}
        </div>
      </>}
      <label>Event type <span>Optional</span><input value={type} maxLength={50} onChange={e => setType(e.target.value)} placeholder="e.g. Workshop" /></label>
      <label className="event-field-wide">Location <span>Optional</span><input value={location} maxLength={200} onChange={e => setLocation(e.target.value)} placeholder="Building, room, or virtual link" /></label>
      <label className="event-field-wide">Description <span>Optional</span><textarea value={description} maxLength={2000} rows={3} onChange={e => setDescription(e.target.value)} placeholder="What should officers know about this event?" /></label>
    </fieldset>
    {error && <p className="event-notice event-error" role="alert">{error}</p>}
    <div className="event-form-footer">
      <button type="button" onClick={dismissForm} disabled={saving}>Cancel</button>
      <button className="event-primary" type="submit" disabled={saving || (repeating && !meetings)}>
        {saving ? "Saving…" : event ? "Save changes" : repeating ? "Create recurring event" : "Create event"}
      </button>
    </div>
  </form>;

  if (event) return form;
  return (
    <dialog className="event-create-dialog" aria-labelledby={headingId}
      ref={dialog => {
        createDialog.current = dialog;
        openCreateDialog(dialog);
      }}
      onCancel={event => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        if (!submitting.current) dismissForm();
      }}>
    {form}
    <dialog ref={customDialog} className="event-repeat-dialog" aria-labelledby={`${headingId}-custom`}>
      <form className="event-form" onSubmit={applyCustomRepeat}>
        <h3 id={`${headingId}-custom`}>Custom repeat</h3>
        <fieldset>
          <label>Repeat every (weeks)
            <input type="number" min="1" max="52" step="1" required value={customDraft.weeks}
              onChange={event => setCustomDraft({ ...customDraft, weeks: event.target.value })} />
          </label>
          <div className="event-field-wide event-repeat-days" role="group" aria-labelledby={`${headingId}-weekdays`}>
            <p id={`${headingId}-weekdays`}>Repeat on</p>
            <div>
              {WEEKDAYS.map((day, index) => (
                <button key={day} type="button" aria-label={day} aria-pressed={customDraft.weekdays.includes(index)}
                  onClick={() => setCustomDraft({ ...customDraft,
                    weekdays: customDraft.weekdays.includes(index)
                      ? customDraft.weekdays.filter(value => value !== index)
                      : [...customDraft.weekdays, index].sort((a, b) => a - b),
                  })}>{day.slice(0, 3)}</button>
              ))}
            </div>
          </div>
          <div className="event-field-wide event-repeat-ending" role="group" aria-labelledby={`${headingId}-ending`}>
            <p id={`${headingId}-ending`}>Ends</p>
            <div>
              {([{ value: "on", label: "On a date" }, { value: "never", label: "Never" },
                { value: "after", label: "After a number of occurrences" }] as const).map(({ value, label }) => (
                <label key={value}>
                  <input type="radio" name={`${headingId}-ending`} value={value} checked={customDraft.ending === value}
                    onChange={() => setCustomDraft({ ...customDraft, ending: value })} />
                  {label}
                </label>
              ))}
            </div>
            {customDraft.ending === "on" && <label>Ends on
              <input type="date" min={startDate || undefined} required value={customDraft.until}
                onChange={event => setCustomDraft({ ...customDraft, until: event.target.value })} />
            </label>}
            {customDraft.ending === "after" && <label>Number of occurrences
              <input type="number" min="1" max={MAX_PREVIEW_MEETINGS} step="1" required value={customDraft.count}
                onChange={event => setCustomDraft({ ...customDraft, count: event.target.value })} />
            </label>}
          </div>
        </fieldset>
        <div className="event-form-footer">
          <button type="button" onClick={() => customDialog.current?.close()}>Cancel</button>
          <button type="submit" className="event-primary" disabled={!customDraft.weekdays.length}>Done</button>
        </div>
      </form>
    </dialog>
    </dialog>
  );
}
