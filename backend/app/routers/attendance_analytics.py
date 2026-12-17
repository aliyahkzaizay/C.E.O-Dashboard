"""Officer-only attendance reporting over saved club check-ins."""
from asyncio import gather
from dataclasses import asdict, dataclass
from datetime import date, datetime, time, timedelta, timezone
from typing import Annotated
from uuid import UUID
from zoneinfo import ZoneInfo

import httpx
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ValidationError

from app.analytics.eligibility import confirmed_pairs, eligible_events
from app.analytics.event_metrics import MonthlyAverage, event_popularity, monthly_averages
from app.analytics.member_metrics import ACTIVE, INACTIVE, MemberEngagement, member_history, organization_engagement
from app.analytics.models import AttendanceRecord, EventRecord, MemberRecord
from app.analytics.periods import DEFAULT_TIMEZONE, ReportingPeriod
from app.dependencies import get_officer_org_id
from app.routers.members import get_supabase_client

router = APIRouter(prefix="/api/analytics", tags=["Analytics"])
PAGE_SIZE = 200


class EventRow(BaseModel):
    event_id: UUID
    event_name: str
    starts_at: datetime


class AttendanceRow(BaseModel):
    event_id: UUID
    member_id: UUID | None
    attendance_id: UUID | None = None


class EventCount(EventRow):
    attendees: int


class AttendanceReport(BaseModel):
    start: date
    end_exclusive: date
    timezone: str
    events: list[EventCount]
    monthly: list[MonthlyAverage]


class MemberRow(BaseModel):
    member_id: UUID
    date_joined: date | None


class EngagementMemberRow(MemberRow):
    name: str


@dataclass(frozen=True)
class NamedMemberEngagement(MemberEngagement):
    name: str


class MemberAttendanceReport(BaseModel):
    start: date
    end_exclusive: date
    timezone: str
    eligible_events: int
    attended_events: int
    percentage: float | None
    history: list[EventRow]


class EngagementSettingsRow(BaseModel):
    engagement_threshold: int | None


class EngagementReport(BaseModel):
    threshold: int | None
    active: int | None
    inactive: int | None
    members: list[NamedMemberEngagement]


async def read_rows(client: httpx.AsyncClient, table: str, params: dict[str, str], model):
    """Page through a deterministic ID order using PostgREST's known row count."""
    rows = []
    try:
        while True:
            response = await client.get(
                f"/rest/v1/{table}",
                params={**params, "limit": str(PAGE_SIZE), "offset": str(len(rows))},
                headers={"Prefer": "count=exact"},
            )
            response.raise_for_status()
            total = int(response.headers["Content-Range"].rsplit("/", 1)[1])
            page = response.json()
            if total < 0 or not isinstance(page, list):
                raise ValueError("Invalid analytics page")
            rows.extend(model.model_validate(row) for row in page)
            if len(rows) >= total:
                return rows
            if not page:
                raise ValueError("Incomplete analytics page")
    except (httpx.HTTPError, ValidationError, ValueError, KeyError, IndexError):
        raise HTTPException(502, "Couldn’t load attendance analytics. Try again shortly.") from None


def reporting_period(start: date | None = None, end: date | None = None):
    now = datetime.now(timezone.utc)
    today = now.astimezone(ZoneInfo(DEFAULT_TIMEZONE)).date()
    month_index = today.year * 12 + today.month - 6
    default_year, default_month = divmod(month_index, 12)
    if (start is None) != (end is None):
        raise HTTPException(422, "Provide both reporting dates.")
    start = start or date(default_year, default_month + 1, 1)
    end = end or today + timedelta(days=1)
    if not 0 < (end - start).days <= 366:
        raise HTTPException(422, "Choose a reporting period between 1 and 366 days.")
    return ReportingPeriod(start, end), now


async def report_records(
    client: httpx.AsyncClient, org_id: UUID, period: ReportingPeriod, now: datetime,
    member_id: UUID | None = None,
    *, include_guests: bool = False,
):
    zone = ZoneInfo(DEFAULT_TIMEZONE)
    lower = datetime.combine(period.start, time.min, zone).isoformat()
    upper = datetime.combine(period.end, time.min, zone).isoformat()
    event_filters = {
        "status": "eq.scheduled",
        "starts_at": f"gte.{lower}",
        "and": f"(starts_at.lt.{upper},starts_at.lte.{now.isoformat()})",
    }
    scope = f"eq.{org_id}"
    member_scope = {"member_id": f"eq.{member_id}"} if member_id else {}
    if not include_guests and member_id is None:
        member_scope = {"member_id": "not.is.null"}
    return await gather(
        read_rows(client, "events", {
            "select": "event_id,event_name,starts_at", "organization_id": scope,
            "order": "event_id.asc", **event_filters,
        }, EventRow),
        read_rows(client, "attendance", {
            "select": "attendance_id,event_id,member_id,event:events!attendance_event_same_club!inner(event_id)",
            "organization_id": scope, "event.organization_id": scope,
            "voided_at": "is.null", "order": "attendance_id.asc",
            **member_scope,
            **{f"event.{key}": value for key, value in event_filters.items()},
        }, AttendanceRow),
    )


@router.get("/attendance", response_model=AttendanceReport)
async def attendance_report(
    org_id: Annotated[UUID, Depends(get_officer_org_id)],
    client: Annotated[httpx.AsyncClient, Depends(get_supabase_client)],
    start: date | None = None,
    end: date | None = None,
):
    """Rank events and calculate monthly averages for a half-open reporting period."""
    period, now = reporting_period(start, end)
    event_rows, attendance_rows = await report_records(client, org_id, period, now, include_guests=True)
    club = str(org_id)
    events = [EventRecord(str(row.event_id), club, row.starts_at) for row in event_rows]
    attendance = [AttendanceRecord(str(row.event_id), str(row.member_id or row.attendance_id)) for row in attendance_rows]
    # Attendance's same-club foreign keys establish member identity without loading private roster fields.
    members = [MemberRecord(member_id, club) for member_id in {row.member_id for row in attendance}]
    rows_by_id = {str(row.event_id): row for row in event_rows}
    return AttendanceReport(
        start=period.start,
        end_exclusive=period.end,
        timezone=DEFAULT_TIMEZONE,
        events=[
            EventCount(**rows_by_id[row.event_id].model_dump(), attendees=row.attendees)
            for row in event_popularity(club, members, events, attendance, period)
        ],
        monthly=monthly_averages(club, members, events, attendance, period),
    )


@router.get("/attendance/members/{member_id}", response_model=MemberAttendanceReport)
async def member_attendance_report(
    member_id: UUID,
    org_id: Annotated[UUID, Depends(get_officer_org_id)],
    client: Annotated[httpx.AsyncClient, Depends(get_supabase_client)],
):
    club = str(org_id)
    rows = await read_rows(client, "members", {
        "select": "member_id,date_joined", "organization_id": f"eq.{club}",
        "member_id": f"eq.{member_id}",
    }, MemberRow)
    if not rows:
        raise HTTPException(404, "Member not found in this club.")

    period, now = reporting_period()
    event_rows, attendance_rows = await report_records(client, org_id, period, now, member_id)
    member = MemberRecord(str(member_id), club, rows[0].date_joined)
    events = [EventRecord(str(row.event_id), club, row.starts_at) for row in event_rows]
    attendance = [AttendanceRecord(str(row.event_id), str(row.member_id)) for row in attendance_rows]
    eligible = eligible_events(member, events, period)
    confirmed = confirmed_pairs(attendance)
    attended = sum((event.id, member.id) in confirmed for event in eligible)
    rows_by_id = {str(row.event_id): row for row in event_rows}

    return MemberAttendanceReport(
        start=period.start,
        end_exclusive=period.end,
        timezone=DEFAULT_TIMEZONE,
        eligible_events=len(eligible),
        attended_events=attended,
        percentage=round(attended * 100 / len(eligible), 2) if eligible else None,
        history=[rows_by_id[event_id] for event_id in reversed(member_history(member, events, attendance))],
    )

@router.get("/engagement", response_model=EngagementReport)
async def engagement_report(
    org_id: Annotated[UUID, Depends(get_officer_org_id)],
    client: Annotated[httpx.AsyncClient, Depends(get_supabase_client)],
):
    club = str(org_id)
    settings = await read_rows(client, "organizations", {
        "select": "engagement_threshold", "organization_id": f"eq.{club}",
    }, EngagementSettingsRow)
    if not settings:
        raise HTTPException(404, "Club not found or unavailable.")
    threshold = settings[0].engagement_threshold
    if threshold is None:
        return EngagementReport(threshold=None, active=None, inactive=None, members=[])

    period, now = reporting_period()
    roster, records = await gather(
        read_rows(client, "members", {
            "select": "member_id,name,date_joined", "organization_id": f"eq.{club}",
            "archived_at": "is.null", "order": "member_id.asc",
        }, EngagementMemberRow),
        report_records(client, org_id, period, now),
    )
    event_rows, attendance_rows = records
    members = [MemberRecord(str(row.member_id), club, row.date_joined) for row in roster]
    events = [EventRecord(str(row.event_id), club, row.starts_at) for row in event_rows]
    attendance = [AttendanceRecord(str(row.event_id), str(row.member_id)) for row in attendance_rows]
    metrics = organization_engagement(club, members, events, attendance, period, threshold)
    names = {str(row.member_id): row.name for row in roster}
    return EngagementReport(
        threshold=threshold,
        active=sum(row.status == ACTIVE for row in metrics),
        inactive=sum(row.status == INACTIVE for row in metrics),
        members=[NamedMemberEngagement(**asdict(row), name=names[row.member_id]) for row in metrics],
    )
