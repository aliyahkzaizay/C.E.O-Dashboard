import httpx
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.routers.check_ins import public_database

TOKEN = "a" * 43
PATH = f"/api/check-ins/{TOKEN}"


@pytest.fixture
def check_in_client():
    state = {"result": None, "calls": [], "status": 200}

    def upstream(request):
        state["calls"].append(request)
        return httpx.Response(state["status"], json=state["result"])

    async def database():
        async with httpx.AsyncClient(
            base_url="https://supabase.example",
            transport=httpx.MockTransport(upstream),
        ) as client:
            yield client

    app.dependency_overrides[public_database] = database
    try:
        yield TestClient(app), state
    finally:
        app.dependency_overrides.pop(public_database)


def test_public_metadata_exposes_only_display_fields(check_in_client):
    client, state = check_in_client
    info = {"display_name": "Welcome event", "identifier_label": "Email", "is_open": True}
    state["result"] = info | {"organization_id": "internal"}
    response = client.get(PATH)
    assert response.json() == info
    assert response.headers["Cache-Control"] == "no-store"
    assert state["calls"][0].url.path.endswith("/get_public_check_in")


def test_public_submission_passes_identifier_and_returns_generic_receipt(check_in_client):
    client, state = check_in_client
    state["result"] = "received"
    response = client.post(PATH, json={"identifier": " 001234 "})
    assert response.status_code == 200
    assert response.json() == {"status": "accepted", "message": "Check-in received."}
    assert response.headers["Cache-Control"] == "no-store"
    assert state["calls"][0].url.path.endswith("/submit_public_check_in")
    assert b'"p_identifier":"001234"' in state["calls"][0].content


@pytest.mark.parametrize(("outcome", "status"), [("not_found", 404), ("closed", 409)])
def test_public_submission_rejects_unavailable_event(check_in_client, outcome, status):
    client, state = check_in_client
    state["result"] = outcome
    assert client.post(PATH, json={"identifier": "001234"}).status_code == status


def test_invalid_inputs_do_not_call_database(check_in_client):
    client, state = check_in_client
    assert client.get("/api/check-ins/invalid").status_code == 404
    assert client.post(PATH, json={"identifier": " "}).status_code == 422
    assert not state["calls"]


def test_database_failure_does_not_expose_details(check_in_client):
    client, state = check_in_client
    state.update(status=500, result={"message": "internal database error"})
    response = client.get(PATH)
    assert response.status_code == 502
    assert "internal database error" not in response.text
