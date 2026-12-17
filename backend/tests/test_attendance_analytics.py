from datetime import date, datetime, timezone

import httpx
import pytest
from fastapi.testclient import TestClient

from app.analytics.periods import ReportingPeriod
from app.main import app
from app.routers import attendance_analytics
from app.routers.members import get_supabase_client

CLUB = "00000000-0000-4000-8000-000000000001"
USER = "00000000-0000-4000-8000-000000000002"
FIRST = "00000000-0000-4000-8000-000000000003"
SECOND = "00000000-0000-4000-8000-000000000004"
URL = "/api/analytics/attendance?start=2026-09-01&end=2026-11-01"
HEADERS = {"X-Org-Id": CLUB}


@pytest.fixture
def analytics_api():
    state = {"role": "admin", "calls": []}

    def upstream(request):
        path = request.url.path
        state["calls"].append(path)
        if path == "/auth/v1/user":
            return httpx.Response(200, json={"id": USER})
        assert request.url.params["organization_id"] == f"eq.{CLUB}"
        if path.endswith("/organization_users"):
            return httpx.Response(200, json=[{"access_role": state["role"]}] if state["role"] else [])
        if path.endswith("/organizations"):
            return httpx.Response(200, json=[{"engagement_threshold": state.get("threshold")}],
                                  headers={"Content-Range": "0-0/1"})
        if path.endswith("/members") and "member_id" not in request.url.params:
            assert request.url.params["archived_at"] == "is.null"
            return httpx.Response(200, json=[
                {"member_id": USER, "name": "Jordan Lee", "date_joined": None},
                {"member_id": FIRST, "name": "Alex Morgan", "date_joined": None},
                {"member_id": SECOND, "name": "Casey Banks", "date_joined": "2026-09-21"},
            ], headers={"Content-Range": "0-2/3"})
        if path.endswith("/members"):
            assert request.url.params["member_id"] == f"eq.{USER}"
            return httpx.Response(200, json=[{"member_id": USER, "date_joined": "2026-09-15"}],
                                  headers={"Content-Range": "0-0/1"})
        if path.endswith("/events"):
            assert "attendance_finalized_at" not in request.url.params
            assert "starts_at.lte." in request.url.params["and"]
            assert request.url.params["status"] == "eq.scheduled"
            rows = [
                {"event_id": FIRST, "event_name": "Workshop", "starts_at": "2026-09-12T12:00:00Z"},
                {"event_id": SECOND, "event_name": "Club meeting", "starts_at": "2026-09-20T12:00:00Z"},
            ]
        else:
            assert path.endswith("/attendance")
            assert request.url.params["voided_at"] == "is.null"
            assert "event.attendance_finalized_at" not in request.url.params
            assert "starts_at.lte." in request.url.params["event.and"]
            assert request.url.params["event.status"] == "eq.scheduled"
            rows = [{"event_id": FIRST, "member_id": USER}]
            if state.get("guest") and "member_id" not in request.url.params:
                rows.append({"event_id": FIRST, "member_id": None, "attendance_id": SECOND})
        return httpx.Response(200, json=rows, headers={"Content-Range": f"0-{len(rows) - 1}/{len(rows)}"})

    async def database():
        async with httpx.AsyncClient(base_url="https://supabase.example", transport=httpx.MockTransport(upstream)) as client:
            yield client

    app.dependency_overrides[get_supabase_client] = database
    try:
        yield TestClient(app), state
    finally:
        app.dependency_overrides.pop(get_supabase_client)


def test_attendance_report_includes_zero_attendance_and_empty_months(analytics_api):
    client, _ = analytics_api
    response = client.get(URL, headers=HEADERS)
    assert response.status_code == 200
    assert response.headers["Cache-Control"] == "no-store"
    report = response.json()
    assert [(event["event_name"], event["attendees"]) for event in report["events"]] == [
        ("Workshop", 1), ("Club meeting", 0),
    ]
    assert report["monthly"][0]["average_attendees"] == 0.5
    assert report["monthly"][1]["average_attendees"] is None
    assert "member_id" not in response.text


def test_non_officer_cannot_read_attendance(analytics_api):
    client, state = analytics_api
    state["role"] = None
    assert client.get(URL, headers=HEADERS).status_code == 404
    assert state["calls"] == ["/auth/v1/user", "/rest/v1/organization_users"]


def test_guests_count_for_the_event_without_becoming_roster_members(analytics_api, monkeypatch):
    client, state = analytics_api
    state.update(guest=True, threshold=50)
    response = client.get(URL, headers=HEADERS)
    assert response.status_code == 200
    assert response.json()["events"][0]["attendees"] == 2

    period = ReportingPeriod(date(2026, 9, 1), date(2026, 11, 1))
    monkeypatch.setattr(attendance_analytics, "reporting_period",
                        lambda: (period, datetime(2026, 11, 1, tzinfo=timezone.utc)))
    engagement = client.get("/api/analytics/engagement", headers=HEADERS)
    assert engagement.status_code == 200
    assert len(engagement.json()["members"]) == 3


def test_invalid_period_is_rejected(analytics_api):
    client, _ = analytics_api
    response = client.get("/api/analytics/attendance?start=2026-11-01&end=2026-09-01", headers=HEADERS)
    assert response.status_code == 422


def test_member_attendance_uses_join_date_for_rate_and_keeps_recorded_history(analytics_api, monkeypatch):
    client, _ = analytics_api
    period = ReportingPeriod(date(2026, 9, 1), date(2026, 11, 1))
    monkeypatch.setattr(attendance_analytics, "reporting_period",
                        lambda: (period, datetime(2026, 11, 1, tzinfo=timezone.utc)))

    response = client.get(f"/api/analytics/attendance/members/{USER}", headers=HEADERS)
    assert response.status_code == 200
    report = response.json()
    assert (report["attended_events"], report["eligible_events"], report["percentage"]) == (0, 1, 0)
    assert [event["event_name"] for event in report["history"]] == ["Workshop"]


def test_engagement_counts_distinguish_inactive_members_and_no_eligible_events(analytics_api, monkeypatch):
    client, state = analytics_api
    state["threshold"] = 50
    period = ReportingPeriod(date(2026, 9, 1), date(2026, 11, 1))
    monkeypatch.setattr(attendance_analytics, "reporting_period",
                        lambda: (period, datetime(2026, 11, 1, tzinfo=timezone.utc)))

    response = client.get("/api/analytics/engagement", headers=HEADERS)
    assert response.status_code == 200
    report = response.json()
    assert (report["active"], report["inactive"]) == (1, 1)
    assert [member["name"] for member in report["members"]] == ["Jordan Lee", "Alex Morgan", "Casey Banks"]
    assert [member["status"] for member in report["members"]] == ["active", "inactive", "not_enough_data"]


def test_engagement_stays_unclassified_until_threshold_is_set(analytics_api):
    client, state = analytics_api
    response = client.get("/api/analytics/engagement", headers=HEADERS)
    assert response.status_code == 200
    assert response.json() == {"threshold": None, "active": None, "inactive": None, "members": []}
    assert "/rest/v1/attendance" not in state["calls"]
