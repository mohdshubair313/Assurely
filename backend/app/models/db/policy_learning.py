"""Owner-bound learning preferences; never evidence approval or processing consent."""
from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import (
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    String,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.models.db import Base
from app.models.db.customer_policy import utcnow


class PolicyLearningEvent(Base):
    __tablename__ = "policy_learning_events"
    __table_args__ = (
        ForeignKeyConstraint(
            ["policy_id", "owner_id"], ["customer_policies.id", "customer_policies.owner_id"]
        ),
        UniqueConstraint("owner_id", "request_key"),
        Index("ix_learning_scope", "policy_id", "owner_id", "member_id", "revision", "topic"),
    )
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    owner_id: Mapped[uuid.UUID] = mapped_column()
    policy_id: Mapped[uuid.UUID] = mapped_column()
    member_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("customer_policy_members.id"))
    revision: Mapped[int] = mapped_column(Integer)
    topic: Mapped[str] = mapped_column(String(30))
    action: Mapped[str] = mapped_column(String(20))
    turn_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("customer_policy_turns.id"))
    request_key: Mapped[uuid.UUID] = mapped_column()
    request_digest: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
