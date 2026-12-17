"""Persist events with the verified officer's Supabase client and RLS scope.

Routes must verify club access first. Never use a service-role client here.
Writes are not retried automatically because a timeout can follow a committed write.
"""
import secrets
from datetime import datetime, timezone
from typing import Literal
from uuid import UUID
from zoneinfo import ZoneInfo

import httpx
from fastapi import HTTPException

from app.analytics.periods import DEFAULT_TIMEZONE
from app.schemas.events import EventCreateRequest, EventListResponse, EventResponse, EventUpdate

EventAction = Literal["open-checkin", "close-checkin", "cancel", "archive", "finalize-attendance"]


async def _request(client: httpx.AsyncClient, method: str, **kwargs) -> httpx.Response:
    """Translate upstream failures without exposing database details or retrying writes."""
    writing = method != "GET"
    try:
        response = await client.request(method, "/rest/v1/events", **kwargs)
        if response.status_code == 401:
            raise HTTPException(401, "Please sign in again.")
        if response.status_code == 403:
            raise HTTPException(403, "You do not have permission to access these events.")
        if response.status_code == 409 and method == "DELETE":
            raise HTTPException(409, "This event has linked records. Archive it to preserve its history.")
        if response.status_code == 409:
            raise HTTPException(409, "The event conflicts with its current state. Refresh events.")
        response.raise_for_status()
        return response
    except httpx.HTTPError:
        message = ("Couldn't confirm the change was saved. Refresh events before trying again."
                   if writing else "Unable to load events. Please try again.")
        raise HTTPException(502, message) from None


def _records(response: httpx.Response) -> list[dict]:
    """Require the list shape returned by PostgREST representations."""
    try:
        rows = response.json()
        if not isinstance(rows, list) or any(not isinstance(row, dict) for row in rows):
            raise ValueError()
        return rows
    except ValueError:
        raise HTTPException(502, "Invalid events response. Refresh events before trying again.") from None


def _event(row: dict, org_id: UUID, event_id: UUID | None = None) -> EventResponse:
    """Validate returned data and ensure it belongs to the requested club/event."""
    try:
        event = EventResponse.model_validate(row)
        if UUID(event.organization_id) != org_id or (event_id and UUID(event.event_id) != event_id):
            raise ValueError()
        UUID(event.event_id)
        return event
    except (ValueError, TypeError):
        raise HTTPException(502, "Invalid events response. Refresh events before trying again.") from None


async def _series_rpc(client, name: str, payload: dict, *, refreshing: bool = False) -> httpx.Response:
    try:
        response = await client.post(f"/rest/v1/rpc/{name}", json=payload)
        if response.status_code == 401:
            raise HTTPException(401, "Please sign in again.")
        if response.status_code == 403:
            raise HTTPException(403, "You do not have permission to manage recurring events.")
        if response.status_code == 409:
            raise HTTPException(409, "This repeat schedule conflicts with an existing series.")
        if response.status_code in (400, 404):
            code = response.json().get("code")
            if response.status_code == 404 and code == "PGRST202":
                if refreshing:
                    # Existing Events pages still work before the migration is applied.
                    return response
                raise HTTPException(503, "Recurring event storage is not available yet.")
            if response.status_code == 400 and code == "22023":
                raise HTTPException(422, "Check the repeat settings and choose up to 60 occurrences for a series with an end date.")
        response.raise_for_status()
        return response
    except (httpx.HTTPError, ValueError, AttributeError):
        message = ("Unable to refresh recurring events. Please try again." if refreshing else
                   "Couldn't confirm the series was saved. Retry with the same settings to avoid duplicates.")
        raise HTTPException(502, message) from None


async def list_events(client, org_id: UUID, include_archived: bool, limit: int, offset: int, upcoming: bool = False, period: str | None = None,
                      search: str = "", semester: str | None = None, month: str | None = None) -> EventListResponse:
    """Read a stable, paginated list scoped to one authorized club."""
    params = {"select": "*", "organization_id": f"eq.{org_id}",
              "order": "starts_at.desc,event_id.asc", "limit": str(limit), "offset": str(offset)}
    if not include_archived or upcoming:
        params["archived_at"] = "is.null"
    date_filters = []
    if upcoming:
        # Filter in storage before pagination so the nearest events are not missed.
        params.update(status="eq.scheduled", starts_at=f"gte.{datetime.now(timezone.utc).isoformat()}",
                      order="starts_at.asc,event_id.asc")
    elif period:
        now = datetime.now(timezone.utc).isoformat()
        comparison = "gt" if period == "upcoming" else "lte"
        # Events with no end time use their start as the period boundary.
        date_filters.append(f"or(ends_at.{comparison}.{now},and(ends_at.is.null,starts_at.{comparison}.{now}))")
        if period == "upcoming":
            params["order"] = "starts_at.asc,event_id.asc"
    if any(ord(char) < 32 for char in search):
        raise HTTPException(422, "Search cannot include control characters.")
    if term := search.strip():
        # Quote a literal PostgreSQL match for PostgREST, including punctuation.
        pattern = ("(?iq)" + term).replace("\\", "\\\\").replace('"', '\\"')
        params["or"] = "(" + ",".join(
            f'{field}.imatch."{pattern}"' for field in ("event_name", "location", "event_type")
        ) + ")"
    zone = ZoneInfo(DEFAULT_TIMEZONE)
    if semester:
        season, year_text = semester.split("-")
        year = int(year_text)
        start = datetime(year, 1 if season == "spring" else 8, 1, tzinfo=zone)
        end_year, end_month = {
            "fall": (year + 1, 1), "spring": (year, 6), "all": (year + 1, 8),
        }[season]
        end = datetime(end_year, end_month, 1, tzinfo=zone)
        date_filters.extend((f"starts_at.gte.{start.isoformat()}", f"starts_at.lt.{end.isoformat()}"))
    if month:
        year, number = map(int, month.split("-"))
        start = datetime(year, number, 1, tzinfo=zone)
        end = datetime(year + number // 12, number % 12 + 1, 1, tzinfo=zone)
        date_filters.extend((f"starts_at.gte.{start.isoformat()}", f"starts_at.lt.{end.isoformat()}"))
        params["order"] = "starts_at.asc,event_id.asc"
    if date_filters:
        params["and"] = f"({','.join(date_filters)})"
    if upcoming or period == "upcoming" or month:
        await _series_rpc(client, "refresh_recurring_events", {"p_org_id": str(org_id)}, refreshing=True)
    response = await _request(client, "GET", params=params, headers={"Prefer": "count=exact"})
    rows = _records(response)
    try:
        total = int(response.headers["Content-Range"].split("/")[-1])
        if total < 0:
            raise ValueError()
    except (KeyError, ValueError):
        raise HTTPException(502, "Invalid event count. Please refresh events.") from None
    return EventListResponse(items=[_event(row, org_id) for row in rows], total=total, limit=limit, offset=offset)


async def create_event(client, org_id: UUID, body: EventCreateRequest) -> EventResponse:
    """Create one event or save a series and its occurrences atomically."""
    data = body.model_dump(mode="json", exclude_unset=True, exclude={"repeat", "series_id"})
    if body.repeat:
        response = await _series_rpc(client, "create_recurring_event", {
            "p_org_id": str(org_id),
            "p_series_id": str(body.series_id),
            "p_event": data,
            "p_repeat": body.repeat.model_dump(mode="json", exclude_none=True),
        })
    else:
        data.update(organization_id=str(org_id), check_in_token=secrets.token_urlsafe(32))
        response = await _request(client, "POST", json=data, headers={"Prefer": "return=representation"})
    rows = _records(response)
    if len(rows) != 1:
        raise HTTPException(502, "Couldn't confirm the event was saved. Refresh events before trying again.")
    return _event(rows[0], org_id)


async def _read(client, org_id: UUID, event_id: UUID) -> dict:
    """Read one event using both identity and club filters."""
    response = await _request(client, "GET", params={"select": "*", "organization_id": f"eq.{org_id}",
                                                    "event_id": f"eq.{event_id}", "limit": "1"})
    rows = _records(response)
    if not rows:
        raise HTTPException(404, "Event not found or unavailable.")
    if len(rows) != 1:
        raise HTTPException(502, "Invalid events response.")
    _event(rows[0], org_id, event_id)
    return rows[0]


async def get_event(client, org_id: UUID, event_id: UUID) -> EventResponse:
    """Return details for an event in the authorized club."""
    return _event(await _read(client, org_id, event_id), org_id, event_id)


async def delete_event(client, org_id: UUID, event_id: UUID) -> None:
    """Permanently remove a closed, unfinalized event if no records reference it."""
    response = await _request(client, "DELETE", params={
        "organization_id": f"eq.{org_id}", "event_id": f"eq.{event_id}",
        "check_in_open": "eq.false", "attendance_finalized_at": "is.null",
    }, headers={"Prefer": "return=representation"})
    rows = _records(response)
    if not rows:
        raise HTTPException(409, "This event is unavailable, has open check-in, or has finalized attendance.")
    if len(rows) != 1:
        raise HTTPException(502, "Couldn’t confirm the event was deleted. Refresh events.")
    _event(rows[0], org_id, event_id)


async def _save(client, org_id: UUID, event_id: UUID, previous: dict, changes: dict) -> EventResponse:
    """Update only if the row has not changed since validation (optimistic concurrency)."""
    version = previous.get("updated_at")
    try:
        if not isinstance(version, str) or datetime.fromisoformat(version.replace("Z", "+00:00")).tzinfo is None:
            raise ValueError()
    except ValueError:
        raise HTTPException(502, "Invalid event version. Refresh events before trying again.") from None
    response = await _request(client, "PATCH", params={"organization_id": f"eq.{org_id}",
        "event_id": f"eq.{event_id}", "updated_at": f"eq.{version}"}, json=changes,
        headers={"Prefer": "return=representation"})
    rows = _records(response)
    if not rows:
        raise HTTPException(409, "The event changed or is no longer available. Refresh events before trying again.")
    if len(rows) != 1:
        raise HTTPException(502, "Couldn't confirm the change was saved. Refresh events before trying again.")
    return _event(rows[0], org_id, event_id)


async def update_event(client, org_id: UUID, event_id: UUID, body: EventUpdate) -> EventResponse:
    """Edit supplied fields while preventing edits to archived events."""
    row = await _read(client, org_id, event_id)
    if row["archived_at"]:
        raise HTTPException(409, "Archived events cannot be edited.")
    existing = _event(row, org_id, event_id)
    start = body.starts_at if body.starts_at is not None else existing.starts_at
    end = body.ends_at if body.ends_at is not None else existing.ends_at
    if end is None:
        raise HTTPException(422, "Enter an end time to save this event.")
    if end <= start:
        raise HTTPException(422, "End time must be after the start time.")
    return await _save(client, org_id, event_id, row, body.model_dump(mode="json", exclude_unset=True))


async def change_event_state(client, org_id: UUID, event_id: UUID, action: EventAction) -> EventResponse:
    """Validate officer lifecycle actions and save against the state that was checked."""
    row = await _read(client, org_id, event_id)
    if row["archived_at"]:
        raise HTTPException(409, "Event is archived.")
    if action in ("open-checkin", "finalize-attendance"):
        if row["status"] == "cancelled":
            raise HTTPException(409, "Event is cancelled.")
        if row["attendance_finalized_at"]:
            raise HTTPException(409, "Attendance already finalized.")
    if action == "open-checkin":
        changes = {"check_in_open": True}
    elif action == "close-checkin":
        changes = {"check_in_open": False}
    elif action == "cancel":
        if row["status"] == "cancelled":
            raise HTTPException(409, "Event already cancelled.")
        changes = {"status": "cancelled", "check_in_open": False}
    elif action == "archive":
        changes = {"archived_at": datetime.now(timezone.utc).isoformat(), "check_in_open": False}
    elif action == "finalize-attendance":
        if row["check_in_open"]:
            raise HTTPException(409, "Close check-in first.")
        changes = {"attendance_finalized_at": datetime.now(timezone.utc).isoformat()}
    else:
        raise HTTPException(422, "Unknown event action.")
    return await _save(client, org_id, event_id, row, changes)
