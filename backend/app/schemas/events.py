"""Validate event requests and describe event API responses."""
from datetime import date, datetime
from enum import Enum
from typing import Literal
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, field_validator, model_validator


class EventStatus(str, Enum):
    """Persisted lifecycle states; check-in and finalization are separate fields."""
    scheduled = "scheduled"
    cancelled = "cancelled"


class EventCreate(BaseModel):
    """Accept event details only; identity and check-in settings are server controlled."""
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    event_name: str = Field(min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=2000)
    starts_at: AwareDatetime
    ends_at: AwareDatetime
    event_type: str | None = Field(default=None, max_length=50)

    location: str | None = Field(default=None, max_length=200)

    @field_validator("description", "event_type", "location", mode="before")
    @classmethod
    def empty_to_none(cls, value):
        """Store blank optional text as missing information."""
        return value.strip() or None if isinstance(value, str) else value

    @model_validator(mode="after")
    def validate_time_range(self):
        if self.starts_at is not None and self.ends_at is not None and self.ends_at <= self.starts_at:
            raise ValueError("End time must be after the start time.")
        return self


class EventRepeat(BaseModel):
    """Describe a calendar rule and its optional stopping condition."""
    model_config = ConfigDict(extra="forbid")
    frequency: Literal["weekly", "monthly", "annually", "custom"]
    time_zone: str = Field(min_length=1, max_length=100)
    interval_weeks: int = Field(default=1, ge=1, le=52)
    weekdays: list[Literal[0, 1, 2, 3, 4, 5, 6]] = Field(default_factory=list, max_length=7)
    end_date: date | None = None
    occurrence_count: int | None = Field(default=None, ge=1, le=60)

    @model_validator(mode="after")
    def validate_rule(self):
        if self.frequency == "custom":
            if not self.weekdays or (self.end_date and self.occurrence_count):
                raise ValueError("Choose weekdays and one ending for the repeat schedule.")
        elif self.model_fields_set & {"interval_weeks", "weekdays", "end_date", "occurrence_count"}:
            raise ValueError("Custom repeat settings require the custom frequency.")
        return self


class EventCreateRequest(EventCreate):
    repeat: EventRepeat | None = None
    series_id: UUID | None = None

    @model_validator(mode="after")
    def validate_series(self):
        if (self.repeat is None) != (self.series_id is None):
            raise ValueError("A recurring event requires both a repeat rule and a series ID.")
        return self


class EventUpdate(EventCreate):
    """Validate partial edits while preventing required fields from being cleared."""
    event_name: str | None = Field(default=None, min_length=1, max_length=200)
    starts_at: AwareDatetime | None = None
    ends_at: AwareDatetime | None = None

    @field_validator("event_name", "starts_at", "ends_at")
    @classmethod
    def require_value(cls, value):
        """Reject explicit nulls; omitted required fields remain unchanged."""
        if value is None:
            raise ValueError("Event name, start time, and end time cannot be cleared.")
        return value

    @model_validator(mode="after")
    def require_changes(self):
        """Reject requests that contain no edits."""
        if not self.model_fields_set:
            raise ValueError("Provide at least one field to update.")
        return self


class EventResponse(BaseModel):
    """Describe one saved event, including officer-only check-in settings."""
    event_id: str
    organization_id: str
    event_name: str
    description: str | None = None
    starts_at: datetime
    ends_at: datetime | None = None
    location: str | None = None
    event_type: str | None = None
    status: EventStatus
    check_in_token: str
    check_in_open: bool
    attendance_finalized_at: datetime | None = None
    archived_at: datetime | None = None


class EventSettingsResponse(BaseModel):
    """Return lifecycle and check-in state after an officer action."""
    event_id: str
    status: EventStatus
    check_in_open: bool
    attendance_finalized_at: datetime | None = None
    archived_at: datetime | None = None


class EventListResponse(BaseModel):
    """Return a page of club events and its total matching count."""
    items: list[EventResponse]
    total: int
    limit: int
    offset: int
