"""Owner-scoped fictional scenario history tables (90-day retention, never policy evidence)."""
from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.types import JSON

from app.models.db import Base
from app.models.db.customer_policy import utcnow


def _json_type() -> Any:
    return JSON().with_variant(JSONB(), "postgresql")


class ScenarioHistoryHead(Base):
    __tablename__ = "scenario_history_heads"
    __table_args__ = (
        CheckConstraint("revision >= 0", name="ck_scenario_history_head_revision"),
    )

    owner_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    revision: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class ScenarioSnapshot(Base):
    __tablename__ = "scenario_snapshots"
    __table_args__ = (
        CheckConstraint("version = 1", name="ck_scenario_snapshot_version"),
        Index("ix_scenario_snapshots_expires_at", "expires_at"),
    )

    owner_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("scenario_history_heads.owner_id", ondelete="CASCADE"), primary_key=True
    )
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    payload_json: Mapped[dict[str, Any]] = mapped_column(_json_type(), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class ScenarioMutationReceipt(Base):
    __tablename__ = "scenario_mutation_receipts"
    __table_args__ = (
        CheckConstraint("resulting_revision >= 0", name="ck_scenario_receipt_revision"),
        Index("ix_scenario_mutation_receipts_expires_at", "expires_at"),
    )

    owner_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("scenario_history_heads.owner_id", ondelete="CASCADE"), primary_key=True
    )
    request_key: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    request_digest: Mapped[str] = mapped_column(String(64), nullable=False)
    resulting_revision: Mapped[int] = mapped_column(BigInteger, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
