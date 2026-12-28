"""Shared private-policy wire primitives for health and life contracts."""
from __future__ import annotations

import uuid

from pydantic import BaseModel, ConfigDict, Field


class Command(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Reference(Command):
    document_id: uuid.UUID
    pdf_page: int = Field(ge=1, le=100)
    clause: str = Field(min_length=1, max_length=200)
    quote: str = Field(min_length=1, max_length=4000)
