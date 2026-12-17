export const EVENT_TIME_ZONE = "America/New_York";

const day = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: EVENT_TIME_ZONE });
const time = new Intl.DateTimeFormat(undefined, {
  hour: "numeric", minute: "2-digit", timeZoneName: "short", timeZone: EVENT_TIME_ZONE,
});
const dateAndTime = new Intl.DateTimeFormat(undefined, {
  month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit",
  timeZoneName: "short", timeZone: EVENT_TIME_ZONE,
});

export function formatEventTime(event: { starts_at: string; ends_at?: string | null }, includeDate = false) {
  const start = new Date(event.starts_at);
  const end = event.ends_at ? new Date(event.ends_at) : null;
  if (!end) return (includeDate ? dateAndTime : time).format(start);
  if (day.format(start) !== day.format(end)) {
    return `${dateAndTime.format(start)} – ${dateAndTime.format(end)}`;
  }
  return (includeDate ? dateAndTime : time).formatRange(start, end);
}
