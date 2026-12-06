"""Public check-in endpoints. The event token scopes every database operation."""
import os
import re
from collections.abc import AsyncIterator
from typing import Annotated, NoReturn
from urllib.parse import urlsplit

import httpx
from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field, ValidationError

router = APIRouter(prefix="/api/check-ins", tags=["Check-in"])
TOKEN_PATTERN = re.compile(r"[A-Za-z0-9_-]{43}")
NO_STORE = {"Cache-Control": "no-store"}


class CheckInInfo(BaseModel):
    display_name: str
    identifier_label: str
    is_open: bool


class CheckInSubmission(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    identifier: str = Field(min_length=1, max_length=254)


class CheckInResult(BaseModel):
    status: str = "accepted"
    message: str = "Check-in received."


def fail(status: int, code: str, message: str) -> NoReturn:
    raise HTTPException(status, {"code": code, "message": message}, headers=NO_STORE)


async def public_database() -> AsyncIterator[httpx.AsyncClient]:
    url = os.getenv("SUPABASE_URL", "").strip().rstrip("/")
    key = os.getenv("SUPABASE_PUBLISHABLE_KEY", "").strip()
    try:
        parsed = urlsplit(url)
        valid = (
            parsed.hostname and not parsed.username and not parsed.password
            and not parsed.path and not parsed.query and not parsed.fragment
            and (parsed.scheme == "https" or (
                parsed.scheme == "http" and parsed.hostname in {"localhost", "127.0.0.1"}
            ))
        )
        parsed.port  # Validate malformed ports.
    except ValueError:
        valid = False
    if not valid or not key.startswith("sb_publishable_"):
        fail(503, "CHECK_IN_UNAVAILABLE", "Check-in is temporarily unavailable.")
    async with httpx.AsyncClient(base_url=url, headers={"apikey": key}, timeout=10.0) as client:
        yield client


Database = Annotated[httpx.AsyncClient, Depends(public_database)]


async def call_rpc(client: httpx.AsyncClient, function: str, token: str, **arguments):
    if not TOKEN_PATTERN.fullmatch(token):
        fail(404, "INVALID_LINK", "This check-in link isn’t valid.")
    try:
        response = await client.post(f"/rest/v1/rpc/{function}", json={"p_token": token, **arguments})
        response.raise_for_status()
        return response.json()
    except (httpx.HTTPError, ValueError):
        fail(502, "CHECK_IN_UNAVAILABLE", "Couldn’t reach check-in. Try again shortly.")


@router.get("/{token}", response_model=CheckInInfo)
async def get_check_in(token: str, response: Response, client: Database):
    result = await call_rpc(client, "get_public_check_in", token)
    if result is None:
        fail(404, "INVALID_LINK", "This check-in link isn’t valid.")
    try:
        info = CheckInInfo.model_validate(result)
    except ValidationError:
        fail(502, "CHECK_IN_UNAVAILABLE", "Couldn’t load check-in. Try again shortly.")
    response.headers.update(NO_STORE)
    return info


@router.post("/{token}", response_model=CheckInResult)
async def submit_check_in(token: str, payload: CheckInSubmission, response: Response, client: Database):
    result = await call_rpc(client, "submit_public_check_in", token, p_identifier=payload.identifier)
    if result == "not_found":
        fail(404, "INVALID_LINK", "This check-in link isn’t valid.")
    if result == "closed":
        fail(409, "CHECK_IN_CLOSED", "Check-in is closed.")
    if result == "invalid_identifier":
        fail(422, "INVALID_IDENTIFIER", "Enter a valid check-in identifier.")
    if result != "received":
        fail(502, "CHECK_IN_UNAVAILABLE", "Couldn’t confirm check-in. Try again shortly.")
    response.headers.update(NO_STORE)
    return CheckInResult()
